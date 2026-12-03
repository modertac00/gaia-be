import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../database/database.tokens';
import type { AuthenticatedUser } from '@/common/auth/interface/authenticated-user';
import { array, generatedKinds, id, Json, object, record, RequestKind, requestEnvelope, requestKinds, requireValue, Status, text, validateInput } from './contracts';
import { messagingConfig } from './config';
import { validateDocumentLocation } from './document';
type DB = PoolClient;
type PublicUser = Pick<AuthenticatedUser, 'id' | 'name'>;
function canonical(v: unknown): string {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (object(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    return JSON.stringify(v) ?? 'null';
}
@Injectable()
export class MessagingRepository {
    constructor(
    @Inject(DATABASE_POOL)
    private readonly pool: Pool) { }
    async transaction<T>(fn: (c: DB) => Promise<T>): Promise<T> { const c = await this.pool.connect(); try {
        await c.query('BEGIN');
        const result = await fn(c);
        await c.query('COMMIT');
        return result;
    }
    catch (e) {
        await c.query('ROLLBACK');
        throw e;
    }
    finally {
        c.release();
    } }
    private async owner(c: DB, researchId: string, userId: string) { const r = await c.query('select id,status from research where id=$1 and requested_by_user_id=$2 for update', [researchId, userId]); if (!r.rowCount)
        throw new NotFoundException('Research was not found'); return r.rows[0]; }
    private checkEnabled() { if (!messagingConfig().submit)
        throw new ServiceUnavailableException('AI task submission is disabled'); }
    private validated(kind: RequestKind, input: Json) { try {
        validateInput(kind, input);
    }
    catch (e) {
        throw new BadRequestException((e as Error).message);
    } }
    private async enqueue(c: DB, researchId: string, kind: RequestKind, input: Json, taskId = randomUUID()) {
        this.validated(kind, input);
        let envelope;
        try {
            envelope = requestEnvelope(taskId, kind, input);
        }
        catch (e) {
            throw new BadRequestException((e as Error).message);
        }
        await c.query('insert into gaia_ai_tasks(id,research_id,kind,input) values($1,$2,$3,$4)', [taskId, researchId, kind, input]);
        await c.query('insert into gaia_ai_outbox(task_id,envelope) values($1,$2)', [taskId, envelope]);
        if (kind === 'research_created')
            await c.query("update research set status='queued',topic=$2,research_type=$3 where id=$1", [researchId, input.question, input.researchType]);
        return { id: taskId, researchId, kind, status: 'queued' };
    }
    private async once<T>(c: DB, user: PublicUser, key: string, operation: unknown, fn: () => Promise<T>): Promise<T> {
        let normalized: string;
        try {
            normalized = id(key, 'Idempotency-Key');
        }
        catch {
            throw new BadRequestException('Idempotency-Key must be a UUID');
        }
        const hash = createHash('sha256').update(canonical(operation)).digest('hex');
        await c.query('select pg_advisory_xact_lock(hashtext($1),hashtext($2))', [user.id, normalized]);
        const existing = await c.query('select request_hash,response from gaia_ai_idempotency where user_id=$1 and request_key=$2', [user.id, normalized]);
        if (existing.rowCount) {
            if (existing.rows[0].request_hash !== hash)
                throw new ConflictException('Idempotency-Key was already used for a different request');
            return existing.rows[0].response as T;
        }
        const result = await fn();
        await c.query('insert into gaia_ai_idempotency(user_id,request_key,request_hash,response) values($1,$2,$3,$4)', [user.id, normalized, hash, result]);
        return result;
    }
    /** Explicit atomic creation path; legacy CRUD stays available without AI side effects. */
    async createResearch(user: PublicUser, body: unknown, key: string) {
        this.checkEnabled();
        let title: string, brief: Json, sections: Json[];
        try {
            const b = record(body, 'body');
            title = text(b.title, 'title', 1, 500);
            brief = record(b.brief, 'brief');
            sections = array(b.sections, 'sections', 1, 30).map(raw => { const s = record(raw, 'section'); return { id: randomUUID(), type: text(s.type, 'section.type'), heading: text(s.heading, 'section.heading', 1, 500) }; });
        }
        catch (e) {
            throw new BadRequestException((e as Error).message);
        }
        const researchId = randomUUID(), noteId = randomUUID();
        const input = { ...brief, researchId, noteId, sections };
        this.validated('research_created', input);
        return this.transaction(c => this.once(c, user, key, { operation: 'createResearch', body }, async () => {
            await c.query("insert into research(id,title,topic,research_type,status,requested_by_user_id) values($1,$2,$3,$4,'queued',$5)", [researchId, title, brief.question, brief.researchType, user.id]);
            await c.query("insert into research_notes(id,request_id,title,version,status,created_by) values($1,$2,$3,1,'draft',$4)", [noteId, researchId, title, user.name]);
            for (const [i, s] of sections.entries())
                await c.query('insert into research_note_sections(id,note_id,position,title,format_metadata) values($1,$2,$3,$4,$5)', [s.id, noteId, i + 1, s.heading, { type: s.type }]);
            return { researchId, noteId, task: await this.enqueue(c, researchId, 'research_created', input) };
        }));
    }
    async submit(user: PublicUser, researchId: string, body: unknown, key: string) {
        this.checkEnabled();
        let kind: RequestKind, input: Json;
        try {
            const b = record(body, 'body');
            requireValue((requestKinds as readonly unknown[]).includes(b.kind), 'kind');
            kind = b.kind as RequestKind;
            input = { ...record(b.input, 'input'), researchId };
            validateInput(kind, input);
            if (kind === 'document_read')
                validateDocumentLocation(input, researchId);
        }
        catch (e) {
            throw new BadRequestException((e as Error).message);
        }
        return this.transaction(c => this.once(c, user, key, { operation: 'submit', researchId, body }, async () => {
            const research = await this.owner(c, researchId, user.id);
            if (research.status === 'archived')
                throw new ConflictException('Research is archived');
            if (kind === 'research_created') {
                const existing = await c.query("select status,input from gaia_ai_tasks where research_id=$1 and kind='research_created' order by created_at desc limit 1", [researchId]);
                const prior = existing.rows[0];
                if (prior && prior.status !== 'failed')
                    throw new ConflictException('Research draft already submitted');
                if (prior) {
                    const same = await c.query('select $1::jsonb = $2::jsonb as same', [prior.input, input]);
                    if (!same.rows[0].same)
                        throw new ConflictException('AI retains the first brief; retry with the original input');
                }
                for (const raw of input.sections as Json[]) {
                    const s = await c.query("select 1 from research_note_sections s join research_notes n on n.id=s.note_id where s.id=$1 and n.id=$2 and n.request_id=$3 and n.status='draft'", [raw.id, input.noteId, researchId]);
                    if (!s.rowCount)
                        throw new BadRequestException('Section does not belong to a draft note in this research');
                }
            }
            else if (kind !== 'clarification') {
                const done = await c.query("select 1 from gaia_ai_tasks where research_id=$1 and kind='research_created' and status='succeeded'", [researchId]);
                if (!done.rowCount)
                    throw new ConflictException('Complete research_created before this operation');
            }
            if (['source_processing', 'classification', 'evidence_extraction', 'note_section_edit', 'document_read'].includes(kind)) {
                const active = await c.query("select 1 from gaia_ai_tasks where research_id=$1 and kind=$2 and status in ('queued','submitted')", [researchId, kind]);
                if (active.rowCount)
                    throw new ConflictException('An AI task of this kind is already pending');
            }
            // Prevent client-selected cross-research identifiers and protect accepted evidence.
            const paper = async (v: unknown) => { const found = await c.query('select 1 from knowledge_base_papers where id=$1 and research_id=$2 union all select 1 from gaia_ai_sources where paper_id=$1 and research_id=$2', [v, researchId]); if (!found.rowCount)
                throw new BadRequestException('Paper does not belong to this research'); };
            const evidence = async (row: Json) => { const e = await c.query('select accepted,paper_id from gaia_ai_evidence where research_id=$1 and row_id=$2', [researchId, row.rowId]); if (e.rowCount && (e.rows[0].accepted || e.rows[0].paper_id !== id(row.paperId, 'paperId')))
                throw new ConflictException('Evidence row is accepted or belongs to another paper'); };
            if (kind === 'source_processing') {
                const links = await c.query('select data from gaia_ai_related_links where research_id=$1', [researchId]);
                const readingList = links.rows[0]?.data?.papers as Json[] | undefined;
                for (const p of input.papers as Json[]) {
                    const pid = id(p.paperId, 'paperId');
                    const found = await c.query('select 1 from knowledge_base_papers where research_id=$1 and id=$2 union all select 1 from gaia_ai_sources where research_id=$1 and paper_id=$2', [researchId, pid]);
                    if (!found.rowCount) {
                        const candidate = readingList?.find(x => x.sourceId === pid);
                        if (!candidate)
                            throw new BadRequestException('Paper does not belong to this research or reading list');
                        await c.query("insert into knowledge_base_papers(id,research_id,title,paper_url,created_by) values($1,$2,$3,$4,$5)", [pid, researchId, text(candidate.title, 'title', 1, 2000), candidate.paperUrl ?? null, user.name]);
                        for (const k of ['title', 'doi', 'authors', 'venue', 'year'])
                            if (candidate[k] != null)
                                p[k] = candidate[k];
                    }
                    const marker = await c.query("select metadata->>'marker' as marker from gaia_ai_sources where research_id=$1 and paper_id=$2", [researchId, pid]);
                    if (marker.rows[0]?.marker)
                        p.marker = Number(marker.rows[0].marker);
                    const conflict = await c.query("select 1 from gaia_ai_sources where research_id=$1 and paper_id<>$2 and metadata->>'marker'=$3 union all select 1 from gaia_ai_tasks t cross join lateral jsonb_array_elements(case when t.kind='source_processing' then t.input->'papers' else '[]'::jsonb end) p where t.research_id=$1 and t.status in ('queued','submitted') and p->>'paperId'<>$2::text and p->>'marker'=$3", [researchId, pid, String(p.marker)]);
                    if (conflict.rowCount)
                        throw new ConflictException('Source marker already assigned');
                    if (p.rowId != null)
                        await evidence(p);
                }
                const markers = (input.papers as Json[]).map(p => p.marker);
                if (new Set(markers).size !== markers.length)
                    throw new BadRequestException('Duplicate source markers');
            }
            if (kind === 'classification' || kind === 'source_question' || (kind === 'document_read' && input.paperId != null))
                await paper(input.paperId);
            if (kind === 'evidence_extraction') {
                for (const r of input.rows as Json[]) {
                    await paper(r.paperId);
                    await evidence(r);
                }
            }
            if (kind === 'note_section_edit') {
                const section = record(input.section, 'section');
                const s = await c.query('select s.content,s.title from research_note_sections s join research_notes n on n.id=s.note_id where s.id=$1 and n.id=$2 and n.request_id=$3', [section.id, input.noteId, researchId]);
                if (!s.rowCount)
                    throw new BadRequestException('Unknown note section');
                input.section = { ...section, content: s.rows[0].content, heading: s.rows[0].title };
                for (const source of (input.sources ?? []) as Json[]) {
                    await paper(source.paperId);
                    const marker = await c.query("select metadata->>'marker' as marker from gaia_ai_sources where research_id=$1 and paper_id=$2", [researchId, source.paperId]);
                    if (!marker.rows[0]?.marker)
                        throw new ConflictException('Source must be processed first');
                    source.marker = Number(marker.rows[0].marker);
                }
                // Accepted evidence comes from the database, not client claims.
                const accepted = await c.query('select data,row_id,paper_id from gaia_ai_evidence where research_id=$1 and accepted=true', [researchId]);
                const attached = new Set(((input.sources ?? []) as Json[]).map(x => id(x.paperId, 'paperId')));
                input.acceptedEvidence = accepted.rows.filter(r => attached.has(r.paper_id)).map(r => ({ ...r.data, rowId: r.row_id, paperId: r.paper_id }));
            }
            return this.enqueue(c, researchId, kind, input);
        }));
    }
    async retryDraft(user: PublicUser, researchId: string, taskId: string, key: string) {
        const r = await this.pool.query("select t.input from gaia_ai_tasks t join research r on r.id=t.research_id where t.id=$1 and t.research_id=$2 and r.requested_by_user_id=$3 and t.kind='research_created' and t.status='failed'", [taskId, researchId, user.id]);
        if (!r.rowCount)
            throw new NotFoundException('Failed research task was not found');
        return this.submit(user, researchId, { kind: 'research_created', input: r.rows[0].input }, key);
    }
    async task(user: PublicUser, researchId: string, taskId: string) { const r = await this.pool.query('select t.id,t.kind,t.status,t.result,t.error,t.created_at,t.updated_at from gaia_ai_tasks t join research r on r.id=t.research_id where t.id=$1 and r.id=$2 and r.requested_by_user_id=$3', [taskId, researchId, user.id]); if (!r.rowCount)
        throw new NotFoundException('AI task was not found'); return r.rows[0]; }
    async tasks(user: PublicUser, researchId: string, offset: number) { return this.transaction(async (c) => { await this.owner(c, researchId, user.id); const r = await c.query('select id,kind,status,created_at,updated_at from gaia_ai_tasks where research_id=$1 order by created_at desc,id limit 101 offset $2', [researchId, offset]); return { items: r.rows.slice(0, 100), nextOffset: r.rows.length > 100 ? offset + 100 : null }; }); }
    async applyEdit(user: PublicUser, researchId: string, taskId: string) {
        return this.transaction(async (c) => {
            const research = await this.owner(c, researchId, user.id);
            if (research.status === 'archived')
                throw new ConflictException('Research is archived');
            const t = await c.query("select input,result from gaia_ai_tasks where id=$1 and research_id=$2 and kind='note_section_edit' and status='succeeded'", [taskId, researchId]);
            if (!t.rowCount)
                throw new NotFoundException('Edit proposal not found');
            const { input, result } = t.rows[0];
            if (typeof result.content !== 'string')
                throw new ConflictException('Invalid edit proposal');
            const section = await c.query("select s.content,n.status from research_note_sections s join research_notes n on n.id=s.note_id where s.id=$1 and n.id=$2 and n.request_id=$3 for update of s", [input.section.id, input.noteId, researchId]);
            if (!section.rowCount)
                throw new NotFoundException('Section not found');
            if (section.rows[0].status !== 'draft')
                throw new ConflictException('Note is not editable');
            if (section.rows[0].content === result.content)
                return { sectionId: input.section.id, applied: true };
            if (section.rows[0].content !== input.section.content)
                throw new ConflictException('Section changed since AI proposal');
            await c.query("update research_note_sections set content=$2,content_format='markdown',format_metadata=format_metadata||$3::jsonb where id=$1", [input.section.id, result.content, { citations: result.citations ?? [], unsupported: result.unsupported ?? [] }]);
            return { sectionId: input.section.id, applied: true };
        });
    }
    async results(user: PublicUser, researchId: string, offset: number) { return this.transaction(async (c) => { await this.owner(c, researchId, user.id); const r = await c.query('select task_id,kind,status,payload,occurred_at,received_at from gaia_ai_results where research_id=$1 order by received_at,task_id limit 101 offset $2', [researchId, offset]); return { items: r.rows.slice(0, 100), nextOffset: r.rows.length > 100 ? offset + 100 : null }; }); }
    async overview(user: PublicUser, researchId: string) { return this.transaction(async (c) => { await this.owner(c, researchId, user.id); const sources = await c.query('select * from gaia_ai_sources where research_id=$1 order by paper_id', [researchId]); const evidence = await c.query('select * from gaia_ai_evidence where research_id=$1 order by row_id', [researchId]); const links = await c.query('select data from gaia_ai_related_links where research_id=$1', [researchId]); return { sources: sources.rows, evidence: evidence.rows, relatedLinks: links.rows[0]?.data ?? null }; }); }
    async acceptEvidence(user: PublicUser, researchId: string, rowId: string) { return this.transaction(async (c) => { await this.owner(c, researchId, user.id); const r = await c.query("update gaia_ai_evidence set accepted=true where research_id=$1 and row_id=$2 and coalesce(data->>'status','ready')='ready' returning row_id", [researchId, rowId]); if (!r.rowCount)
        throw new NotFoundException('Ready evidence row was not found'); return { rowId, accepted: true }; }); }
    async claim() { const token = randomUUID(); const r = await this.pool.query(`with candidate as (select task_id from gaia_ai_outbox where sent_at is null and next_attempt_at<=now() and (lease_until is null or lease_until<now()) order by next_attempt_at for update skip locked limit 1) update gaia_ai_outbox o set lease_token=$1,lease_until=now()+interval '90 seconds',attempts=attempts+1 from candidate where o.task_id=candidate.task_id returning o.task_id,o.envelope,o.attempts`, [token]); return r.rows[0] ? { ...r.rows[0], token } : null; }
    async sent(taskId: string, token: string) { await this.transaction(async (c) => { await c.query('select r.id from research r join gaia_ai_tasks t on t.research_id=r.id where t.id=$1 for update of r', [taskId]); const r = await c.query('update gaia_ai_outbox set sent_at=now(),lease_token=null,lease_until=null where task_id=$1 and lease_token=$2 returning task_id', [taskId, token]); if (r.rowCount) {
        const submitted = await c.query("update gaia_ai_tasks set status='submitted',updated_at=now() where id=$1 and status='queued' returning kind,research_id", [taskId]);
        if (submitted.rows[0]?.kind === 'research_created')
            await c.query("update research set status='researching' where id=$1 and status='queued'", [submitted.rows[0].research_id]);
    } }); }
    async retry(taskId: string, token: string, attempts: number) { await this.pool.query("update gaia_ai_outbox set lease_token=null,lease_until=null,next_attempt_at=now()+$3*interval '1 second' where task_id=$1 and lease_token=$2", [taskId, token, Math.min(300, 2 ** Math.min(attempts, 8))]); }
    /** Acknowledge only after the inbox and all projections commit. */
    async persist(s: Status) {
        return this.transaction(async (c) => {
            const research = await c.query('select id,status from research where id=$1 for update', [s.researchId]);
            if (!research.rowCount)
                throw new Error('Unknown research; retain for redrive');
            const task = await c.query('select id,kind,research_id,input,status,created_at from gaia_ai_tasks where id=$1', [s.taskId]);
            const original = task.rows[0];
            if (original) {
                requireValue(original.research_id === s.researchId && original.kind === s.kind, 'task identity mismatch');
            }
            else {
                requireValue(generatedKinds.includes(s.kind), 'unknown task');
                const known = await c.query("select 1 from gaia_ai_tasks where research_id=$1 and kind in ('research_created','source_processing') limit 1", [s.researchId]);
                requireValue(known.rowCount, 'unsolicited result');
            }
            const inserted = await c.query('insert into gaia_ai_results(task_id,research_id,kind,status,payload,occurred_at) values($1,$2,$3,$4,$5,$6) on conflict(task_id) do nothing returning task_id', [s.taskId, s.researchId, s.kind, s.status, s.payload, s.occurredAt]);
            if (!inserted.rowCount) {
                const old = await c.query('select research_id,kind,payload=$2::jsonb as same from gaia_ai_results where task_id=$1', [s.taskId, s.payload]);
                requireValue(old.rows[0].research_id === s.researchId && old.rows[0].kind === s.kind && old.rows[0].same, 'conflicting replay');
                return;
            }
            if (s.result && research.rows[0].status !== 'archived')
                await this.project(c, original ? { ...s, occurredAt: new Date(original.created_at).toISOString() } : s, original?.input);
            if (research.rows[0].status !== 'archived' && !s.result && s.kind === 'evidence_extraction' && !original && object(s.error?.details)) {
                const d = s.error?.details as Json;
                await this.evidence(c, s, id(d.rowId, 'rowId'), id(d.paperId, 'paperId'), { ...d, status: 'failed', error: s.error });
            }
            if (original) {
                await c.query('update gaia_ai_tasks set status=$2,result=$3,error=$4,updated_at=now() where id=$1', [s.taskId, s.status, s.result ?? null, s.error ?? null]);
                if (s.kind === 'research_created')
                    await c.query("update research set status=$2 where id=$1 and status in ('queued','researching')", [s.researchId, s.status === 'succeeded' ? 'draft_ready' : 'requested']);
            }
        });
    }
    private async source(c: DB, s: Status, paperId: string, field: 'document' | 'classification', data: Json) { const at = field + '_at'; await c.query(`insert into gaia_ai_sources(research_id,paper_id,${field},${at}) values($1,$2,$3,$4) on conflict(research_id,paper_id) do update set ${field}=excluded.${field},${at}=excluded.${at} where gaia_ai_sources.${at} is null or gaia_ai_sources.${at}<=excluded.${at}`, [s.researchId, paperId, data, s.occurredAt]); }
    private async evidence(c: DB, s: Status, rowId: string, paperId: string, data: Json) { const r = await c.query('select paper_id from gaia_ai_evidence where research_id=$1 and row_id=$2', [s.researchId, rowId]); requireValue(!r.rowCount || r.rows[0].paper_id === paperId, 'evidence paper mismatch'); await c.query('insert into gaia_ai_evidence(research_id,row_id,paper_id,data,updated_at) values($1,$2,$3,$4,$5) on conflict(research_id,row_id) do update set data=excluded.data,updated_at=excluded.updated_at where not gaia_ai_evidence.accepted and gaia_ai_evidence.updated_at<=excluded.updated_at', [s.researchId, rowId, paperId, data, s.occurredAt]); }
    private async project(c: DB, s: Status, input?: Json) {
        const result = s.result!;
        const paperId = () => id(result.paperId, 'paperId');
        switch (s.kind) {
            case 'related_papers':
                for (const raw of array(result.papers, 'papers', 0, 200)) {
                    const p = record(raw, 'paper');
                    const pid = id(p.paperId, 'paperId');
                    const title = text(p.title, 'title', 1, 2000);
                    await c.query('insert into gaia_ai_sources(research_id,paper_id,metadata) values($1,$2,$3) on conflict(research_id,paper_id) do update set metadata=gaia_ai_sources.metadata||excluded.metadata', [s.researchId, pid, p]);
                    const existing = await c.query('select research_id from knowledge_base_papers where id=$1', [pid]);
                    requireValue(!existing.rowCount || existing.rows[0].research_id === s.researchId, 'paper ownership mismatch');
                    await c.query("insert into knowledge_base_papers(id,research_id,title,description,paper_url,created_by) values($1,$2,$3,$4,$5,'gaia-ai') on conflict(id) do nothing", [pid, s.researchId, title, typeof p.relevanceReason === 'string' ? p.relevanceReason : '', typeof p.paperUrl === 'string' ? p.paperUrl : null]);
                }
                break;
            case 'document_ready':
                await this.source(c, s, paperId(), 'document', result);
                break;
            case 'document_read':
                if (result.paperId != null)
                    await this.source(c, s, paperId(), 'document', result);
                break;
            case 'source_classified':
            case 'classification':
                await this.source(c, s, paperId(), 'classification', result);
                break;
            case 'evidence_extraction':
                if (Array.isArray(result.rows)) {
                    for (const raw of result.rows) {
                        const r = record(raw, 'row');
                        await this.evidence(c, s, id(r.rowId, 'rowId'), id(r.paperId, 'paperId'), r);
                    }
                }
                else
                    await this.evidence(c, s, id(result.rowId, 'rowId'), paperId(), { ...result, status: 'ready' });
                break;
            case 'source_processing':
                for (const raw of array(result.papers, 'papers', 0, 50)) {
                    const p = record(raw, 'paper');
                    const pid = id(p.paperId, 'paperId');
                    const original = (input?.papers as Json[] | undefined)?.find(x => id(x.paperId, 'paperId') === pid);
                    if (original)
                        await c.query('insert into gaia_ai_sources(research_id,paper_id,metadata) values($1,$2,$3) on conflict(research_id,paper_id) do update set metadata=gaia_ai_sources.metadata||excluded.metadata', [s.researchId, pid, original]);
                    if (object(p.document))
                        await this.source(c, s, pid, 'document', p.document);
                    if (object(p.classification))
                        await this.source(c, s, pid, 'classification', p.classification);
                    if (object(p.evidence))
                        await this.evidence(c, s, id(p.evidence.rowId, 'rowId'), pid, p.evidence);
                }
                break;
            case 'note_section_ready': {
                const note = id(result.noteId, 'noteId'), section = id(result.sectionId, 'sectionId');
                requireValue(typeof result.content === 'string', 'section content');
                const found = await c.query('select 1 from research_note_sections s join research_notes n on n.id=s.note_id where s.id=$1 and n.id=$2 and n.request_id=$3', [section, note, s.researchId]);
                requireValue(found.rowCount, 'unknown section');
                await c.query("update research_note_sections s set content=$4,content_format='markdown',format_metadata=s.format_metadata||$5::jsonb from research_notes n where s.id=$1 and s.note_id=$2 and n.id=s.note_id and n.request_id=$3 and n.status='draft' and s.content=''", [section, note, s.researchId, result.content, { citations: result.citations ?? [], unsupported: result.unsupported ?? [] }]);
                break;
            }
            case 'related_links': {
                const generated = text(result.generatedAt, 'generatedAt');
                requireValue(Number.isFinite(Date.parse(generated)), 'generatedAt');
                await c.query('insert into gaia_ai_related_links(research_id,generated_at,data) values($1,$2,$3) on conflict(research_id) do update set generated_at=excluded.generated_at,data=excluded.data where gaia_ai_related_links.generated_at<excluded.generated_at', [s.researchId, generated, result]);
                break;
            }
            // Clarification, search, source question, edit proposals and final draft summary are preserved verbatim in task/results. Never auto-accept AI edit proposals.
        }
    }
}

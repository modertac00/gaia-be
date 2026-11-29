import { randomUUID } from 'node:crypto';
export type Json = Record<string, unknown>;
export const requestKinds = ['clarification', 'research_created', 'paper_search', 'source_processing', 'classification', 'evidence_extraction', 'source_question', 'note_section_edit', 'document_read'] as const;
export type RequestKind = typeof requestKinds[number];
export const generatedKinds = ['related_papers', 'document_ready', 'source_classified', 'evidence_extraction', 'note_section_ready', 'related_links'];
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const object = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
export function requireValue(condition: unknown, field: string): asserts condition { if (!condition)
    throw new Error(`Invalid ${field}`); }
export function record(v: unknown, field: string): Json { requireValue(object(v), field); return v; }
export function id(v: unknown, field: string): string { requireValue(uuid(v), field); return v.toLowerCase(); }
export function text(v: unknown, field: string, min = 1, max = 1000): string { requireValue(typeof v === 'string' && v.trim().length >= min && v.trim().length <= max, field); return v.trim(); }
export function integer(v: unknown, field: string, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): number { requireValue(typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max, field); return v; }
export function array(v: unknown, field: string, min = 0, max = 200): unknown[] { requireValue(Array.isArray(v) && v.length >= min && v.length <= max, field); return v; }
function choice(v: unknown, field: string, values: readonly string[]): string { const s = text(v, field); requireValue(values.includes(s), field); return s; }
const labels = ['supporting', 'contradicting', 'mentioning'];
function optionalText(v: unknown, f: string, max: number) { if (v !== undefined && v !== null)
    text(v, f, 0, max); }
function optionalLabel(v: unknown, f: string) { if (v !== undefined && v !== null)
    choice(v, f, labels); }
function years(o: Json, required: boolean) { if (required || o.publicationYearFrom != null)
    integer(o.publicationYearFrom, 'publicationYearFrom'); if (required || o.publicationYearTo != null)
    integer(o.publicationYearTo, 'publicationYearTo'); if (typeof o.publicationYearFrom === 'number' && typeof o.publicationYearTo === 'number')
    requireValue(o.publicationYearFrom <= o.publicationYearTo, 'publication year range'); }
function brief(o: Json) { choice(o.researchType, 'researchType', ['academic', 'business', 'market', 'sustainability']); text(o.question, 'question', 10, 1000); text(o.citationStyle, 'citationStyle', 1, 32); years(o, true); integer(o.minSources, 'minSources', 1, 50); }
export function validateInput(kind: RequestKind, input: Json): void {
    id(input.researchId, 'researchId');
    switch (kind) {
        case 'clarification':
            brief(input);
            break;
        case 'research_created': {
            brief(input);
            id(input.noteId, 'noteId');
            const ids = new Set<string>();
            for (const raw of array(input.sections, 'sections', 1, 30)) {
                const s = record(raw, 'section');
                const sid = id(s.id, 'section.id');
                requireValue(!ids.has(sid), 'duplicate section.id');
                ids.add(sid);
                text(s.type, 'section.type');
                optionalText(s.heading, 'section.heading', 500);
            }
            for (const raw of array(input.clarifications ?? [], 'clarifications', 0, 20)) {
                const a = record(raw, 'clarification');
                text(a.question, 'clarification.question', 1, 1000);
                text(a.answer, 'clarification.answer', 1, 4000);
            }
            break;
        }
        case 'paper_search':
            text(input.supports, 'supports', 1, 10000);
            years(input, false);
            if (input.limit != null)
                integer(input.limit, 'limit', 1, 20);
            for (const v of array(input.reliability ?? [], 'reliability', 0, 4))
                choice(v, 'reliability', ['peer_reviewed', 'report', 'regulation', 'press']);
            for (const v of array(input.mustInclude ?? [], 'mustInclude', 0, 100))
                text(v, 'mustInclude');
            break;
        case 'source_processing': {
            const ids = new Set<string>();
            for (const raw of array(input.papers, 'papers', 1, 50)) {
                const p = record(raw, 'paper');
                const pid = id(p.paperId, 'paperId');
                requireValue(!ids.has(pid), 'duplicate paperId');
                ids.add(pid);
                if (p.rowId != null)
                    id(p.rowId, 'rowId');
                integer(p.marker, 'marker', 1);
                optionalText(p.doi, 'doi', 300);
                optionalText(p.title, 'title', 1000);
                optionalText(p.venue, 'venue', 500);
                if (p.year != null)
                    integer(p.year, 'year');
                for (const a of array(p.authors ?? [], 'authors', 0, 50))
                    text(a, 'author');
            }
            break;
        }
        case 'classification':
            id(input.paperId, 'paperId');
            text(input.reason, 'reason', 10, 1000);
            optionalLabel(input.currentClassification, 'currentClassification');
            optionalLabel(input.requestedClassification, 'requestedClassification');
            break;
        case 'evidence_extraction': {
            const ids = new Set<string>();
            for (const raw of array(input.rows, 'rows', 1, 200)) {
                const r = record(raw, 'row');
                const rid = id(r.rowId, 'rowId');
                requireValue(!ids.has(rid), 'duplicate rowId');
                ids.add(rid);
                id(r.paperId, 'paperId');
            }
            break;
        }
        case 'source_question':
            id(input.paperId, 'paperId');
            text(input.questionId, 'questionId');
            text(input.question, 'question', 1, 1000);
            break;
        case 'note_section_edit': {
            text(input.editId, 'editId');
            id(input.noteId, 'noteId');
            const section = record(input.section, 'section');
            id(section.id, 'section.id');
            text(section.type, 'section.type');
            optionalText(section.heading, 'heading', 500);
            optionalText(section.content, 'content', 50000);
            const mode = choice(input.mode, 'mode', ['revise', 'draft']);
            if (mode === 'revise')
                text(input.instruction, 'instruction', 1, 4000);
            else
                optionalText(input.instruction, 'instruction', 4000);
            for (const raw of array(input.history ?? [], 'history', 0, 50)) {
                const m = record(raw, 'history');
                choice(m.role, 'history.role', ['user', 'assistant']);
                text(m.text, 'history.text', 0, 8000);
                if (m.proposalNumber != null)
                    integer(m.proposalNumber, 'proposalNumber', 1);
            }
            if (input.latestProposal != null) {
                const p = record(input.latestProposal, 'latestProposal');
                integer(p.proposalNumber, 'proposalNumber', 1);
                text(p.content, 'proposal.content', 0, 50000);
            }
            for (const raw of array(input.sources ?? [], 'sources', 0, 200)) {
                const s = record(raw, 'source');
                id(s.paperId, 'paperId');
                integer(s.marker, 'marker', 1);
                optionalLabel(s.classification, 'classification');
            }
            for (const raw of array(input.acceptedEvidence ?? [], 'acceptedEvidence', 0, 500)) {
                const r = record(raw, 'evidence');
                id(r.rowId, 'rowId');
                id(r.paperId, 'paperId');
                for (const [k, max] of Object.entries({ study: 500, method: 1000, sample: 1000, reportedError: 2000, locator: 100 }))
                    optionalText(r[k], k, max);
            }
            break;
        }
        case 'document_read':
            if (input.paperId != null)
                id(input.paperId, 'paperId');
            for (const k of ['storageKey', 'downloadUrl', 'fileName', 'mimeType'])
                text(input[k], k, 1, 8192);
            choice(input.origin, 'origin', ['source_full_text', 'source_abstract', 'user_upload']);
            break;
    }
}
export function requestEnvelope(taskId: string, kind: RequestKind, input: Json) {
    id(taskId, 'taskId');
    validateInput(kind, input);
    const envelope = { messageId: randomUUID(), type: 'ai.task.requested', correlationId: taskId, sequence: 0, occurredAt: new Date().toISOString(), version: 1, payload: { kind, taskId, input } };
    requireValue(Buffer.byteLength(JSON.stringify(envelope), 'utf8') <= 256 * 1024, 'message size (contract limit 256 KiB)');
    return envelope;
}
export interface Status {
    taskId: string;
    researchId: string;
    kind: string;
    status: 'succeeded' | 'failed';
    occurredAt: string;
    result?: Json;
    error?: Json;
    payload: Json;
}
export function parseStatus(body: string): Status {
    const e = record(JSON.parse(body), 'envelope');
    requireValue(e.type === 'ai.task.status' && e.version === 1 && e.sequence === 0, 'status envelope');
    id(e.messageId, 'messageId');
    const p = record(e.payload, 'payload');
    const taskId = id(p.taskId, 'taskId');
    requireValue(id(e.correlationId, 'correlationId') === taskId, 'correlationId');
    const kind = text(p.kind, 'kind');
    requireValue((requestKinds as readonly string[]).includes(kind) || generatedKinds.includes(kind), 'kind');
    requireValue(p.status === 'succeeded' || p.status === 'failed', 'status');
    requireValue(p.status === 'succeeded' ? p.error == null : p.result == null, 'result/error exclusivity');
    const result = p.status === 'succeeded' ? record(p.result, 'result') : undefined;
    const error = p.status === 'failed' ? record(p.error, 'error') : undefined;
    if (error) {
        text(error.code, 'error.code');
        text(error.message, 'error.message', 1, 10000);
    }
    const researchId = id(p.researchId ?? result?.researchId, 'researchId');
    if (result?.researchId != null)
        requireValue(id(result.researchId, 'result.researchId') === researchId, 'researchId mismatch');
    const occurredAt = text(e.occurredAt, 'occurredAt');
    requireValue(Number.isFinite(Date.parse(occurredAt)), 'occurredAt');
    return { taskId, researchId, kind, status: p.status, occurredAt, result, error, payload: p };
}

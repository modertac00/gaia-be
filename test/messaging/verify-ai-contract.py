"""Run after npm build: node test/messaging/cross-contract.cjs | PYTHONPATH=/path/to/moderta-ai-backend python3 test/messaging/verify-ai-contract.py"""
import json,sys
from app.schemas.queue import (ClarificationInput,ResearchCreatedInput,PaperSearchTaskInput,SourceProcessingTaskInput,ClassificationTaskInput,EvidenceExtractionTaskInput,SourceQuestionTaskInput,NoteSectionEditInput,DocumentReadTaskInput)
models=dict(clarification=ClarificationInput,research_created=ResearchCreatedInput,paper_search=PaperSearchTaskInput,source_processing=SourceProcessingTaskInput,classification=ClassificationTaskInput,evidence_extraction=EvidenceExtractionTaskInput,source_question=SourceQuestionTaskInput,note_section_edit=NoteSectionEditInput,document_read=DocumentReadTaskInput)
messages=json.load(sys.stdin)
for envelope in messages:
 payload=envelope['payload'];assert envelope['type']=='ai.task.requested' and envelope['version']==1 and envelope['sequence']==0 and envelope['correlationId']==payload['taskId']
 models[payload['kind']].model_validate(payload['input']);print('PASS',payload['kind'])
assert {m['payload']['kind'] for m in messages}==set(models)

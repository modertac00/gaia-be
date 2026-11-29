import { Json, requireValue, text } from './contracts';
/** Only presigned GET URLs for an explicitly configured, research-scoped S3 bucket.
 * Never relay arbitrary URLs to the AI document downloader. Bucket provisioning/upload signing is external. */
export function validateDocumentLocation(input: Json, researchId: string, env: NodeJS.ProcessEnv = process.env) {
    const bucket = env.AI_DOCUMENT_BUCKET, region = env.AWS_REGION || 'ap-south-1';
    requireValue(bucket && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket), 'document storage bucket is not configured');
    const key = text(input.storageKey, 'storageKey', 1, 1024);
    requireValue(key.startsWith(`gaia/${researchId}/`) && !key.split('/').some(part => !part || part === '.' || part === '..'), 'research storage key');
    const url = new URL(text(input.downloadUrl, 'downloadUrl', 1, 8192));
    requireValue(url.protocol === 'https:' && url.hostname === `${bucket}.s3.${region}.amazonaws.com` && !url.port && !url.username && !url.password && !url.hash, 'trusted S3 URL');
    requireValue(decodeURIComponent(url.pathname.slice(1)) === key, 'storage key/URL mismatch');
    requireValue(url.searchParams.get('X-Amz-Algorithm') === 'AWS4-HMAC-SHA256' && /^[0-9a-f]{64}$/i.test(url.searchParams.get('X-Amz-Signature') || '') && url.searchParams.has('X-Amz-Credential'), 'presigned URL');
    const stamp = url.searchParams.get('X-Amz-Date') || '', expires = Number(url.searchParams.get('X-Amz-Expires'));
    requireValue(/^\d{8}T\d{6}Z$/.test(stamp) && Number.isInteger(expires) && expires > 0 && expires <= 604800, 'presigned expiry');
    const date = Date.parse(`${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`);
    requireValue(Number.isFinite(date) && date <= Date.now() + 300000 && date + expires * 1000 - Date.now() >= 3600000, 'presigned URL needs at least one hour remaining');
    requireValue(input.mimeType === 'application/pdf', 'PDF MIME type');
}

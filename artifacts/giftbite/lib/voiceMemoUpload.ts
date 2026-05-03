/**
 * Helper used by the gift-builder + cover-tab screens to upload a locally-
 * recorded voice memo to object storage right before posting POST /gifts.
 *
 * Flow:
 *   1. Ask the API for a presigned PUT URL via POST /gifts/voice-upload.
 *   2. Read the local recording (`file://...`) as a Blob.
 *   3. PUT the Blob directly to GCS using the signed URL.
 *   4. Return the `objectPath` the server will recognize.
 */
export async function uploadVoiceMemo(
  apiPost: (path: string, body: any) => Promise<any>,
  localUri: string,
): Promise<string> {
  const upload = (await apiPost("/gifts/voice-upload", {})) as {
    uploadURL: string;
    objectPath: string;
  };
  const fileResp = await fetch(localUri);
  const blob = await fileResp.blob();
  const putResp = await fetch(upload.uploadURL, {
    method: "PUT",
    headers: { "Content-Type": blob.type || "audio/m4a" },
    body: blob,
  });
  if (!putResp.ok) {
    throw new Error(`Voice memo upload failed (${putResp.status})`);
  }
  return upload.objectPath;
}

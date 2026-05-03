import * as ImagePicker from "expo-image-picker";

/**
 * Profile-photo upload helper used by the profile tab.
 *
 * Flow:
 *   1. Ask for media-library permission and launch the picker.
 *   2. Request a presigned PUT URL from POST /users/me/photo-upload-url.
 *   3. PUT the picked image binary directly to GCS.
 *   4. PATCH /users/me with `{ profilePhoto: objectPath }` via the supplied
 *      `updateUser` so AppContext state stays in sync.
 *
 * Returns the updated user, or `null` if the user cancelled the picker.
 * Throws on permission denial or upload failure so the caller can show an alert.
 */
export async function pickAndUploadProfilePhoto(
  apiPost: (path: string, body: any) => Promise<any>,
  updateUser: (updates: { profilePhoto: string }) => Promise<void>,
): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error("Photo library permission is required to set a profile photo.");
  }

  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.85,
  });
  if (picked.canceled || !picked.assets?.[0]) {
    return null;
  }
  const asset = picked.assets[0];

  const upload = (await apiPost("/users/me/photo-upload-url", {})) as {
    uploadURL: string;
    objectPath: string;
  };

  const fileResp = await fetch(asset.uri);
  const blob = await fileResp.blob();
  const contentType = asset.mimeType || blob.type || "image/jpeg";
  const putResp = await fetch(upload.uploadURL, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: blob,
  });
  if (!putResp.ok) {
    throw new Error(`Photo upload failed (${putResp.status})`);
  }

  await updateUser({ profilePhoto: upload.objectPath });
  return upload.objectPath;
}

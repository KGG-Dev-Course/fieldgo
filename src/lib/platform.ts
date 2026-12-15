import Constants from "expo-constants";
import { fetch as expoFetch } from "expo/fetch";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import type { Fetch, PhotoBody } from "@/core/api";
import type { MobileSession } from "@/core/contracts";
import type { SqlDb } from "@/core/db";

/**
 * Where the BFF is. The default works on an emulator or USB phone after `adb reverse tcp:4000 tcp:4000`
 * (in testing, Expo Go's fetch never connected to the emulator's 10.0.2.2 host alias). A phone on
 * Wi-Fi sets EXPO_PUBLIC_API_URL=http://<computer's LAN IP>:4000 instead.
 */
export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? "http://127.0.0.1:4000";

export async function openDb(): Promise<SqlDb> {
  return SQLite.openDatabaseAsync("fieldgo.db");
}

/** expo/fetch (Expo also installs it as the global fetch) streams expo-file-system Files inside FormData. */
export const appFetch: Fetch = (url, init) => expoFetch(url, init as never) as unknown as Promise<Response>;

export const photoBody: PhotoBody = (photo, fields) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("photo", new File(photo.uri) as unknown as Blob, photo.name);
  return form;
};

export async function isOnline(): Promise<boolean> {
  const s = await Network.getNetworkStateAsync();
  return s.isConnected !== false && s.isInternetReachable !== false;
}

export function onNetworkChange(listener: (online: boolean) => void) {
  const sub = Network.addNetworkStateListener((s) => listener(s.isConnected !== false && s.isInternetReachable !== false));
  return () => sub.remove();
}

// ---- session in the OS keystore -------------------------------------------------------------------

const SESSION_KEY = "fieldgo.session";

export async function loadSession(): Promise<MobileSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  const s = JSON.parse(raw) as MobileSession;
  return Date.parse(s.expiresAt) > Date.now() ? s : null;
}

export async function saveSession(s: MobileSession | null) {
  if (s) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(s));
  else await SecureStore.deleteItemAsync(SESSION_KEY);
}

// ---- photos ---------------------------------------------------------------------------------------

const PHOTO_DIR = new Directory(Paths.document, "photos");

/**
 * Opens the camera (or the gallery) and keeps a copy of the picture in the app's own storage, scaled to
 * 1600 px wide JPEG: sharp enough for OCR, small enough (~300 KB) to upload on a weak signal. The copy
 * stays until the driver signs out, so a queued upload survives the app being closed.
 */
export async function takePhoto(source: "camera" | "library", clientId: string): Promise<string | null> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("FieldGo needs the camera to photograph documents. Allow it in Settings.");
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];

  const ctx = ImageManipulator.manipulate(asset.uri);
  if (asset.width > 1600) ctx.resize({ width: 1600 });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });

  if (!PHOTO_DIR.exists) PHOTO_DIR.create({ intermediates: true });
  const dest = new File(PHOTO_DIR, `${clientId}.jpg`);
  if (dest.exists) dest.delete();
  await new File(saved.uri).copy(dest);
  return dest.uri;
}

export function deletePhoto(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}

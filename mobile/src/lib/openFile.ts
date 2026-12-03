import { Linking, Platform } from "react-native";
import * as Sharing from "expo-sharing";
import { cacheDirectory, downloadAsync } from "expo-file-system/legacy";
import { mediaUrl } from "../api/client";
import { session } from "../api/session";

/*
 * Opens an uploaded file that needs the signed-in user's token (protected
 * folders such as enterprise-documents). A phone's browser carries no token,
 * so the file is downloaded with it and handed to the share sheet, where the
 * person can open it in a viewer or save it. The web preview opens it in a tab.
 */
export const openProtectedFile = async (url: string, name = "document") => {
  const full = mediaUrl(url) || url;
  if (Platform.OS === "web") {
    await Linking.openURL(full);
    return;
  }
  const token = await session.getToken();
  const safe = String(name || "document").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 80) || "document";
  const extension = /\.[a-z0-9]{1,6}$/i.test(safe) ? "" : (url.match(/\.[a-z0-9]{1,6}(?=$|\?)/i)?.[0] || "");
  const target = `${cacheDirectory}${Date.now()}-${safe}${extension}`;
  const result = await downloadAsync(full, target, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (result.status === 403) throw new Error("You are not allowed to open this document.");
  if (result.status >= 400) throw new Error("Couldn't open this document.");
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { dialogTitle: name });
  else await Linking.openURL(result.uri);
};

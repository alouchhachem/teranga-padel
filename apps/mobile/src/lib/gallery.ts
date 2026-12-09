import {
  PHOTO_MAX_SIDE,
  PHOTO_QUALITY_STEPS,
  PHOTO_TARGET_BYTES,
  THUMB_MAX_SIDE,
  THUMB_QUALITY,
  fitWithin,
  photoFileError,
  photoFileName,
  photoSourceError,
  type GalleryPhoto,
} from '@tournois/core';
import type { PreparedPhoto } from '@tournois/supabase';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { Alert, Linking, Platform } from 'react-native';

/*
 * Galerie photos dans l'app : préparation des photos avant l'envoi et enregistrement d'une photo.
 *
 * - Préparation sur le téléphone (`expo-image-manipulator`) : plus grand côté réduit à 2000 px, JPEG ~80 %
 *   (qualité abaissée si la photo dépasse ~700 Ko), vignette 480 px. Le nouvel encodage ne garde aucune
 *   métadonnée (EXIF, GPS) ; le sélecteur est ouvert sans lecture des EXIF.
 * - Enregistrer : la photo (adresse signée de courte durée) est téléchargée dans le cache puis ajoutée aux
 *   photos du téléphone (`expo-media-library`, écriture seule).
 * - « Tout télécharger » ouvre l'onglet Photos sur le site : un ZIP de 300 photos (~150 Mo) dépasse ce qu'il est
 *   raisonnable de construire en mémoire dans l'app ; le site le génère par lots de 100 dans le navigateur.
 */

async function bytes(uri: string): Promise<ArrayBuffer> {
  return (await fetch(uri)).arrayBuffer();
}

/** Prépare une photo choisie (rien n'est envoyé ici). Lève une erreur dont le message est une clé traduisible. */
export async function preparePhoto(asset: ImagePickerAsset): Promise<PreparedPhoto> {
  const problem = photoSourceError({ type: asset.mimeType ?? '', size: asset.fileSize ?? 0 });
  if (problem) throw new Error(problem);
  try {
    const width = asset.width || PHOTO_MAX_SIDE;
    const height = asset.height || PHOTO_MAX_SIDE;
    const size = fitWithin(width, height, PHOTO_MAX_SIDE);
    const context = ImageManipulator.manipulate(asset.uri);
    if (size.width < width || size.height < height || !asset.width) context.resize(asset.width ? size : { width: PHOTO_MAX_SIDE });
    const image = await context.renderAsync();
    let body: ArrayBuffer | null = null;
    let saved = { width: 0, height: 0 };
    for (const quality of PHOTO_QUALITY_STEPS) {
      const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
      saved = result;
      body = await bytes(result.uri);
      if (body.byteLength <= PHOTO_TARGET_BYTES) break;
    }
    const thumbContext = ImageManipulator.manipulate(asset.uri);
    thumbContext.resize(fitWithin(saved.width, saved.height, THUMB_MAX_SIDE));
    const thumbResult = await (await thumbContext.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: THUMB_QUALITY });
    const thumb = await bytes(thumbResult.uri);
    if (!body) throw new Error('gallery.errors.readFailed');
    const error = photoFileError({ type: 'image/jpeg', size: body.byteLength }, saved.width, saved.height);
    if (error) throw new Error(error);
    return { body, thumb, width: saved.width, height: saved.height };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('gallery.')) throw e;
    throw new Error('gallery.errors.readFailed');
  }
}

/** Enregistre une photo dans les photos du téléphone ; sur le web, ouvre le téléchargement du navigateur. */
export async function savePhoto(photo: Pick<GalleryPhoto, 'id' | 'createdAt'>, downloadUrl: string): Promise<'saved' | 'denied' | 'web'> {
  if (Platform.OS === 'web') {
    await Linking.openURL(downloadUrl);
    return 'web';
  }
  const permission = await requestPermissionsAsync(true, ['photo']);
  if (!permission.granted) return 'denied';
  const file = new File(Paths.cache, photoFileName(photo));
  const downloaded = await File.downloadFileAsync(downloadUrl, file, { idempotent: true });
  try {
    await Asset.create(downloaded.uri);
  } finally {
    try {
      downloaded.delete();
    } catch {
      // Fichier temporaire : le cache est vidé par le système.
    }
  }
  return 'saved';
}

/** Demande de confirmation (fenêtre du système ; `confirm` du navigateur sur le web). */
export function confirmAction(title: string, text: string, labels: { cancel: string; confirm: string }, run: () => void, destructive = false): void {
  if (Platform.OS === 'web') {
    if (window.confirm(text)) run();
    return;
  }
  Alert.alert(title, text, [
    { text: labels.cancel, style: 'cancel' },
    { text: labels.confirm, style: destructive ? 'destructive' : 'default', onPress: run },
  ]);
}

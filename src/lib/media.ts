import { logError } from './logger';
import { Kind } from "../constants";
import { MediaVariant, PrimalNote } from "../types/primal";
import { signEvent } from "./nostrAPI";
import { readServerOverride } from "./serverOverrides";

export const getMediaUrl = (url: string | undefined, size = 'o', animated = 1) => {
  if (!url) {
    return;
  }
  // Only a well-formed https override is used; the app shows a banner while one is in use.
  const mediaServer = readServerOverride('mediaServer');

  if (!mediaServer) {
    return url;
  }

  const encodedUrl = encodeURIComponent(url);

  return `${mediaServer}/media-cache?s=${size}&a=${animated}&u=${encodedUrl}`;
}

export let startTimes: number[] = [];

export const uploadMediaChunk = async (
  uploader: string | undefined,
  subid: string,
  uploadId: string,
  data: string,
  offset: number,
  fileLength: number,
  socket: WebSocket | undefined,
  index: number,
) => {
  if (!uploader) {
    return false;
  }

  const event = {
    kind: Kind.UploadChunk,
    tags: [['p', uploader]],
    created_at: Math.floor((new Date()).getTime() / 1000),
    content: JSON.stringify({
      file_length: fileLength,
      upload_id: uploadId,
      offset,
      data,
    }),
  };

  try {
    const signedNote = await signEvent(event);

    const message = JSON.stringify([
      "REQ",
      subid,
      {cache: ["upload_chunk", { event_from_user: signedNote }]},
    ]);

    if (socket) {
      const e = new CustomEvent('send', { detail: { message, ws: socket }});

      startTimes[index] = Date.now();

      socket.send(message);
      socket.dispatchEvent(e);
    } else {
      throw('no_socket');
    }


    return true;
  } catch (reason) {
    logError('Failed to upload: ', reason);
    return false;
  }
};


export const uploadMediaCancel = async (
  uploader: string | undefined,
  subid: string,
  uploadId: string,
  socket: WebSocket | undefined,
) => {
  if (!uploader) {
    return false;
  }

  const event = {
    kind: Kind.UploadChunk,
    tags: [['p', uploader]],
    created_at: Math.floor((new Date()).getTime() / 1000),
    content: JSON.stringify({
      upload_id: uploadId,
    }),
  };

  try {
    const signedNote = await signEvent(event);

    const message = JSON.stringify([
      "REQ",
      subid,
      {cache: ["upload_chunk", { event_from_user: signedNote }]},
    ])

    if (socket) {
      socket.send(message);
    } else {
      throw('no_socket');
    }

    return true;
  } catch (reason) {
    logError('Failed to cancel upload: ', reason);
    return false;
  }
};

export const uploadMediaConfirm = async (
  uploader: string | undefined,
  subid: string,
  uploadId: string,
  fileLength: number,
  sha256: string,
  socket: WebSocket | undefined,
) => {
  if (!uploader) {
    return false;
  }

  const event = {
    kind: Kind.UploadChunk,
    tags: [['p', uploader]],
    created_at: Math.floor((new Date()).getTime() / 1000),
    content: JSON.stringify({
      upload_id: uploadId,
      file_length: fileLength,
      sha256,
    }),
  };

  try {
    const signedNote = await signEvent(event);

    const message = JSON.stringify([
      "REQ",
      subid,
      {cache: ["upload_complete", { event_from_user: signedNote }]},
    ]);

    if (socket) {
      socket.send(message);
    } else {
      throw('no_socket');
    }

    return true;
  } catch (reason) {
    logError('Failed to complete upload: ', reason);
    return false;
  }
};

export const getMediaVariantFromTags = (tags: string[][], url: string) => {
  const mediaTags = (tags || []).filter(t => t[0] === 'imeta');
  const relevantTag = mediaTags.find(t => t.find(p => p === `url ${url}`));

  if (!relevantTag) return undefined;

  const dim = relevantTag.find(p => p.startsWith('dim '))?.split(' ')[1].split('x');

  if (!dim || dim.length !== 2) return undefined;

  const dom = url.split('.');
  const mt = relevantTag.find(p => p.startsWith('m '))?.split(' ')[1] || '';

  const dur = relevantTag.find(p => p.startsWith('duration '))?.split(' ')[1] || '0';

  return {
    s: 'o',
    a: 0,
    w: parseInt(dim[0]),
    h: parseInt(dim[1]),
    mt,
    media_url: url,
    dur: parseFloat(dur),
  } as MediaVariant
}

/**
 * Byte-level codec for URL segments: UTF-8 text -> raw DEFLATE -> unpadded Base64URL.
 */

import { Inflate, deflateSync } from 'fflate';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

export class SegmentError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'SegmentError';
	}
}

export function base64UrlEncode(bytes: Uint8Array): string {
	let out = '';
	let i = 0;
	for (; i + 2 < bytes.length; i += 3) {
		const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
		out +=
			ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
	}
	const rest = bytes.length - i;
	if (rest === 1) {
		const n = bytes[i] << 16;
		out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63];
	} else if (rest === 2) {
		const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
		out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63];
	}
	return out;
}

export function base64UrlDecode(text: string): Uint8Array {
	if (text.length % 4 === 1)
		throw new SegmentError('invalid Base64URL length (truncated segment?)');
	const out = new Uint8Array(Math.floor((text.length * 3) / 4));
	let o = 0;
	let acc = 0;
	let bits = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		const v = c < 128 ? LOOKUP[c] : -1;
		if (v < 0) {
			throw new SegmentError(
				`invalid character ${JSON.stringify(text[i])} at position ${i} (segments use unpadded Base64URL: A-Z a-z 0-9 - _)`
			);
		}
		acc = (acc << 6) | v;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			out[o++] = (acc >> bits) & 255;
		}
	}
	return out.subarray(0, o);
}

export function compress(text: string): Uint8Array {
	return deflateSync(new TextEncoder().encode(text), { level: 9, mem: 8 });
}

/** Inflate with a hard output cap (protects against decompression bombs). */
export function decompress(data: Uint8Array, maxBytes: number): string {
	const chunks: Uint8Array[] = [];
	let total = 0;
	let overflow = false;
	const inflater = new Inflate((chunk) => {
		total += chunk.length;
		if (total > maxBytes) {
			overflow = true;
			throw new SegmentError(`decompressed size exceeds the limit of ${maxBytes} bytes`);
		}
		chunks.push(chunk);
	});
	try {
		inflater.push(data, true);
	} catch (e) {
		if (overflow)
			throw new SegmentError(`decompressed size exceeds the limit of ${maxBytes} bytes`);
		throw new SegmentError(`not valid DEFLATE data (${(e as Error).message})`);
	}
	const buf = new Uint8Array(total);
	let o = 0;
	for (const c of chunks) {
		buf.set(c, o);
		o += c.length;
	}
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(buf);
	} catch {
		throw new SegmentError('decompressed data is not valid UTF-8');
	}
}

export function encodeSegment(text: string): { segment: string; bytes: number } {
	const bytes = compress(text);
	return { segment: base64UrlEncode(bytes), bytes: bytes.length };
}

export function decodeSegment(
	segment: string,
	maxCompressed: number,
	maxDecompressed: number
): string {
	if (segment.length === 0) throw new SegmentError('segment is empty');
	if (segment.length > Math.ceil((maxCompressed * 4) / 3) + 4) {
		throw new SegmentError(
			`segment is longer than the ${maxCompressed}-byte compressed limit allows`
		);
	}
	const bytes = base64UrlDecode(segment);
	if (bytes.length > maxCompressed) {
		throw new SegmentError(
			`compressed size ${bytes.length} bytes exceeds the limit of ${maxCompressed} bytes`
		);
	}
	return decompress(bytes, maxDecompressed);
}

export function compressedSizeOf(segment: string): number {
	const n = segment.length;
	return Math.floor((n * 3) / 4);
}

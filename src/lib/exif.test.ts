import { describe, expect, it } from "vitest";
import { extractPhotoExif } from "./exif";

/**
 * Builds a minimal valid JPEG containing an APP1 EXIF segment with:
 * - DateTimeOriginal = "2026:11:14 15:30:00"
 * - GPS = 50° 03' 52.92" N, 19° 56' 42.00" E (Cracovia: ~50.0647, 19.9450)
 */
function buildJpegWithExif(): Uint8Array {
  const tiff: number[] = [];
  const pushU16 = (v: number) => tiff.push((v >> 8) & 0xff, v & 0xff); // Big endian ("MM")
  const pushU32 = (v: number) => tiff.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const pushAscii = (s: string) => {
    for (let i = 0; i < s.length; i++) tiff.push(s.charCodeAt(i));
    tiff.push(0);
  };
  const pushRational = (num: number, den: number) => {
    pushU32(num);
    pushU32(den);
  };

  // TIFF Header (MM, 42, IFD0 offset = 8)
  tiff.push(0x4d, 0x4d, 0x00, 0x2a);
  pushU32(8);

  // IFD0: 2 entries (ExifIFDPointer 0x8769, GPSInfoIFDPointer 0x8825)
  // IFD0 starts at 8: 2 + 2*12 + 4 = 30 bytes -> ends at 38
  pushU16(2);
  // Entry 1: ExifIFDPointer -> offset 38
  pushU16(0x8769);
  pushU16(4); // LONG
  pushU32(1);
  pushU32(38);
  // Entry 2: GPSInfoIFDPointer -> offset 76 (ExifIFD = 2 + 12 + 4 = 18 bytes at 38..56, date string 20 bytes at 56..76)
  pushU16(0x8825);
  pushU16(4); // LONG
  pushU32(1);
  pushU32(76);
  pushU32(0); // next IFD = 0

  // ExifIFD at 38: 1 entry (DateTimeOriginal 0x9003)
  pushU16(1);
  pushU16(0x9003);
  pushU16(2); // ASCII
  pushU32(20);
  pushU32(56); // offset of "2026:11:14 15:30:00\0"
  pushU32(0);
  pushAscii("2026:11:14 15:30:00"); // 20 bytes (56..76)

  // GPS IFD at 76: 4 entries (LatRef 1, Lat 2, LonRef 3, Lon 4)
  // GPS IFD size = 2 + 4*12 + 4 = 54 bytes -> ends at 130
  pushU16(4);
  // GPSLatitudeRef = "N\0" (inline 4 bytes: 'N', 0, 0, 0)
  pushU16(0x0001);
  pushU16(2);
  pushU32(2);
  tiff.push(0x4e, 0x00, 0x00, 0x00);
  // GPSLatitude = 3 RATIONAL (24 bytes at 130..154)
  pushU16(0x0002);
  pushU16(5);
  pushU32(3);
  pushU32(130);
  // GPSLongitudeRef = "E\0"
  pushU16(0x0003);
  pushU16(2);
  pushU32(2);
  tiff.push(0x45, 0x00, 0x00, 0x00);
  // GPSLongitude = 3 RATIONAL (24 bytes at 154..178)
  pushU16(0x0004);
  pushU16(5);
  pushU32(3);
  pushU32(154);
  pushU32(0);

  // Latitude: 50 deg, 3 min, 52.92 sec -> 50.0647
  pushRational(50, 1);
  pushRational(3, 1);
  pushRational(5292, 100);

  // Longitude: 19 deg, 56 min, 42.00 sec -> 19.9450
  pushRational(19, 1);
  pushRational(56, 1);
  pushRational(4200, 100);

  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const app1Length = 2 + exifHeader.length + tiff.length;
  const jpeg = [
    0xff,
    0xd8, // SOI
    0xff,
    0xe1, // APP1
    (app1Length >> 8) & 0xff,
    app1Length & 0xff,
    ...exifHeader,
    ...tiff,
    0xff,
    0xd9, // EOI
  ];
  return new Uint8Array(jpeg);
}

describe("extractPhotoExif", () => {
  it("extracts capture date and GPS coordinates from JPEG EXIF metadata", async () => {
    const jpeg = buildJpegWithExif();
    const res = await extractPhotoExif(jpeg);
    expect(res.capturedDate).toBe("2026-11-14");
    expect(res.lat).toBeCloseTo(50.0647, 3);
    expect(res.lon).toBeCloseTo(19.945, 3);
  });

  it("returns nulls gracefully for invalid or non-EXIF buffers", async () => {
    const res = await extractPhotoExif(new Uint8Array([1, 2, 3, 4]));
    expect(res).toEqual({ capturedDate: null, lat: null, lon: null });
  });
});

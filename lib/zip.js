/* 极简 ZIP 写入器：仅用 STORE（不压缩），可用于 DOCX 与图片包，无第三方依赖。 */
(function (global) {
  'use strict';

  var CRC_TABLE = null;

  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    CRC_TABLE = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[i] = c >>> 0;
    }
    return CRC_TABLE;
  }

  function crc32(bytes) {
    var table = crcTable();
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data === 'string') {
      if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(data);
      var out = [];
      for (var i = 0; i < data.length; i++) {
        var code = data.charCodeAt(i);
        if (code < 128) out.push(code);
        else if (code < 2048) out.push(192 | (code >> 6), 128 | (code & 63));
        else out.push(224 | (code >> 12), 128 | ((code >> 6) & 63), 128 | (code & 63));
      }
      return new Uint8Array(out);
    }
    throw new Error('不支持的 ZIP 数据类型');
  }

  function dosDateTime(date) {
    var year = Math.max(1980, date.getFullYear());
    return {
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
    };
  }

  function Zip() {
    this.entries = [];
  }

  Zip.prototype.add = function (name, data) {
    var bytes = toBytes(data);
    var stamp = dosDateTime(new Date());
    this.entries.push({
      name: String(name),
      bytes: bytes,
      crc: crc32(bytes),
      date: stamp.date,
      time: stamp.time,
      offset: 0
    });
    return this;
  };

  Zip.prototype.toUint8Array = function () {
    var entries = this.entries;
    var nameBytes = entries.map(function (e) { return toBytes(e.name); });
    var localSize = 0;
    var centralSize = 0;
    entries.forEach(function (e, i) {
      localSize += 30 + nameBytes[i].length + e.bytes.length;
      centralSize += 46 + nameBytes[i].length;
    });
    var total = localSize + centralSize + 22;
    var out = new Uint8Array(total);
    var view = new DataView(out.buffer);
    var pos = 0;

    entries.forEach(function (e, i) {
      e.offset = pos;
      var nb = nameBytes[i];
      view.setUint32(pos, 0x04034b50, true);
      view.setUint16(pos + 4, 20, true);
      view.setUint16(pos + 6, 0x0800, true);
      view.setUint16(pos + 8, 0, true);
      view.setUint16(pos + 10, e.time, true);
      view.setUint16(pos + 12, e.date, true);
      view.setUint32(pos + 14, e.crc, true);
      view.setUint32(pos + 18, e.bytes.length, true);
      view.setUint32(pos + 22, e.bytes.length, true);
      view.setUint16(pos + 26, nb.length, true);
      view.setUint16(pos + 28, 0, true);
      pos += 30;
      out.set(nb, pos);
      pos += nb.length;
      out.set(e.bytes, pos);
      pos += e.bytes.length;
    });

    var centralStart = pos;
    entries.forEach(function (e, i) {
      var nb = nameBytes[i];
      view.setUint32(pos, 0x02014b50, true);
      view.setUint16(pos + 4, 20, true);
      view.setUint16(pos + 6, 20, true);
      view.setUint16(pos + 8, 0x0800, true);
      view.setUint16(pos + 10, 0, true);
      view.setUint16(pos + 12, e.time, true);
      view.setUint16(pos + 14, e.date, true);
      view.setUint32(pos + 16, e.crc, true);
      view.setUint32(pos + 20, e.bytes.length, true);
      view.setUint32(pos + 24, e.bytes.length, true);
      view.setUint16(pos + 28, nb.length, true);
      view.setUint16(pos + 30, 0, true);
      view.setUint16(pos + 32, 0, true);
      view.setUint16(pos + 34, 0, true);
      view.setUint16(pos + 36, 0, true);
      view.setUint32(pos + 38, 0, true);
      view.setUint32(pos + 42, e.offset, true);
      pos += 46;
      out.set(nb, pos);
      pos += nb.length;
    });

    view.setUint32(pos, 0x06054b50, true);
    view.setUint16(pos + 4, 0, true);
    view.setUint16(pos + 6, 0, true);
    view.setUint16(pos + 8, entries.length, true);
    view.setUint16(pos + 10, entries.length, true);
    view.setUint32(pos + 12, centralSize, true);
    view.setUint32(pos + 16, centralStart, true);
    view.setUint16(pos + 20, 0, true);
    return out;
  };

  Zip.prototype.generate = function (mime) {
    var bytes = this.toUint8Array();
    return new Blob([bytes], { type: mime || 'application/zip' });
  };

  global.WTZip = Zip;
  global.WTZipHelpers = { crc32: crc32, toBytes: toBytes };
})(typeof window !== 'undefined' ? window : globalThis);

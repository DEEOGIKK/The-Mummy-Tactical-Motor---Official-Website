// Self-contained ISO/IEC 18004 QR Code SVG Generator (Byte mode, ECC Level L, Versions 1..10)
// Zero external CDN dependencies — guaranteed crisp SVG QR rendering.

(function () {
  // Capacity & EC table for ECC Level L (Versions 1..10):
  // [totalDataCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2]
  const VERSION_TABLE = {
    1: [19, 7, 1, 19, 0, 0],
    2: [34, 10, 1, 34, 0, 0],
    3: [55, 15, 1, 55, 0, 0],
    4: [80, 20, 1, 80, 0, 0],
    5: [108, 26, 1, 108, 0, 0],
    6: [136, 18, 2, 68, 0, 0],
    7: [156, 20, 2, 78, 0, 0],
    8: [194, 24, 2, 97, 0, 0],
    9: [232, 30, 2, 116, 0, 0],
    10: [274, 18, 2, 68, 2, 69]
  };

  const ALIGNMENT_POS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50]
  };

  // Precomputed GF(256) exp/log tables with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Array(ecCount).fill(0);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res.shift();
      res.push(0);
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      out.push(c & 0xff);
    }
    return out;
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const totalData = VERSION_TABLE[v][0];
      const countBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + byteLen * 8;
      if (neededBits <= totalData * 8) return v;
    }
    throw new Error('QR data too long (max ~270 bytes)');
  }

  function buildCodewords(bytes, version) {
    const [totalData, ecPerBlock, g1Count, g1Data, g2Count, g2Data] = VERSION_TABLE[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Mode: Byte (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator (up to 4 zeros)
    const maxBits = totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);

    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataCodewords.push(byte);
    }

    const pads = [0xec, 0x11];
    let padIdx = 0;
    while (dataCodewords.length < totalData) {
      dataCodewords.push(pads[padIdx % 2]);
      padIdx++;
    }

    // Split into blocks & compute EC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Count; i++) {
      const blk = dataCodewords.slice(offset, offset + g1Data);
      offset += g1Data;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
    }
    for (let i = 0; i < g2Count; i++) {
      const blk = dataCodewords.slice(offset, offset + g2Data);
      offset += g2Data;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeRemainder(blk, ecPerBlock));
    }

    const result = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) result.push(blk[i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const ec of ecBlocks) {
        result.push(ec[i]);
      }
    }
    return result;
  }

  function createMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Int8Array(size)); // 0/1
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, dark) {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    }

    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark =
            inBox &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, dark);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const pos = ALIGNMENT_POS[version];
    for (const r of pos) {
      for (const c of pos) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const dark = i % 2 === 0;
      if (!isFunc[6][i]) setFunc(6, i, dark);
      if (!isFunc[i][6]) setFunc(i, 6, dark);
    }

    // Dark module + reserve format info
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) isFunc[8][i] = 1;
      if (!isFunc[i][8]) isFunc[i][8] = 1;
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) isFunc[8][size - 1 - i] = 1;
      if (!isFunc[size - 1 - i][8]) isFunc[size - 1 - i][8] = 1;
    }

    // Reserve version info for v >= 7
    if (version >= 7) {
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 3; j++) {
          isFunc[i][size - 11 + j] = 1;
          isFunc[size - 11 + j][i] = 1;
        }
      }
    }

    return { size, modules, isFunc };
  }

  function placeData(matrix, codewords) {
    const { size, modules, isFunc } = matrix;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let up = true;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = up ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            modules[r][c] = bit;
          }
        }
      }
      up = !up;
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function drawFormatAndVersion(modules, size, version, mask) {
    // ECC L = 01 (binary) -> data = (01 << 3) | mask
    const data = (0b01 << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;

    for (let i = 0; i < 6; i++) modules[8][i] = (bits >>> i) & 1;
    modules[8][7] = (bits >>> 6) & 1;
    modules[8][8] = (bits >>> 7) & 1;
    modules[7][8] = (bits >>> 8) & 1;
    for (let i = 9; i < 15; i++) modules[14 - i][8] = (bits >>> i) & 1;

    for (let i = 0; i < 8; i++) modules[size - 1 - i][8] = (bits >>> i) & 1;
    for (let i = 8; i < 15; i++) modules[8][size - 15 + i] = (bits >>> i) & 1;
    modules[size - 8][8] = 1;

    if (version >= 7) {
      let vrem = version;
      for (let i = 0; i < 12; i++) vrem = (vrem << 1) ^ ((vrem >>> 11) * 0x1f25);
      const vbits = (version << 12) | vrem;
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        modules[a][b] = bit;
        modules[b][a] = bit;
      }
    }
  }

  function penaltyScore(modules, size) {
    let score = 0;
    // Rule 1: 5+ consecutive same color in row/col
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === modules[r][c - 1]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === modules[r - 1][c]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    return score;
  }

  function encode(text) {
    const bytes = utf8Bytes(String(text));
    const version = chooseVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const base = createMatrix(version);
    placeData(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestModules = null;

    for (let mask = 0; mask < 8; mask++) {
      const cand = base.modules.map((row) => Int8Array.from(row));
      for (let r = 0; r < base.size; r++) {
        for (let c = 0; c < base.size; c++) {
          if (!base.isFunc[r][c] && maskBit(mask, r, c)) {
            cand[r][c] ^= 1;
          }
        }
      }
      drawFormatAndVersion(cand, base.size, version, mask);
      const s = penaltyScore(cand, base.size);
      if (s < bestScore) {
        bestScore = s;
        bestMask = mask;
        bestModules = cand;
      }
    }

    return { size: base.size, modules: bestModules, version, mask: bestMask };
  }

  function toSvg(text, pixelSize = 180) {
    const { size, modules } = encode(text);
    const quiet = 4;
    const total = size + quiet * 2;
    let pathD = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) {
          pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code Pembayaran"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${pathD}" fill="#141715"/></svg>`;
  }

  const api = { encode, toSvg };
  if (typeof window !== 'undefined') window.MTM_QR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

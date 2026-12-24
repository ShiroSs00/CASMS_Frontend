/**
 * Pure zero-dependency ISO/IEC 18004 QR Code encoder (Versions 1..20, Error Correction Level M, Byte mode).
 * Renders a scannable SVG matrix entirely in local memory with zero external requests, zero storage,
 * and zero third-party npm dependencies.
 */

type VersionSpec = readonly [
  version: number,
  ecPerBlock: number,
  g1Blocks: number,
  g1Data: number,
  g2Blocks: number,
  g2Data: number,
]

// ISO/IEC 18004 Table 9 — Error Correction Level M (Versions 1..20)
const VERSION_SPECS_M: readonly VersionSpec[] = [
  [1, 10, 1, 16, 0, 0],
  [2, 16, 1, 28, 0, 0],
  [3, 26, 1, 44, 0, 0],
  [4, 18, 2, 32, 0, 0],
  [5, 24, 2, 43, 0, 0],
  [6, 16, 4, 27, 0, 0],
  [7, 18, 4, 31, 0, 0],
  [8, 22, 2, 38, 2, 39],
  [9, 22, 3, 36, 2, 37],
  [10, 26, 4, 43, 1, 44],
  [11, 30, 1, 50, 4, 51],
  [12, 22, 6, 36, 2, 37],
  [13, 22, 8, 37, 1, 38],
  [14, 24, 4, 40, 5, 41],
  [15, 24, 5, 41, 5, 42],
  [16, 28, 7, 45, 3, 46],
  [17, 28, 10, 46, 1, 47],
  [18, 26, 9, 43, 4, 44],
  [19, 26, 3, 44, 11, 45],
  [20, 26, 3, 41, 13, 42],
]

// ISO/IEC 18004 Table E.1 — Alignment pattern center coordinates (Versions 1..20)
const ALIGNMENT_CENTERS: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
]

// Precomputed GF(256) exp/log tables for primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
  }
  return poly
}

function rsComputeRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount)
  const rem = new Uint8Array(ecCount)
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0]
    for (let j = 0; j < ecCount - 1; j += 1) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor)
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor)
  }
  return rem
}

function bchFormatBits(ecLevelBits: number, mask: number): number {
  const data = (ecLevelBits << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ (((rem >> 9) & 1) * 0x537)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function golayVersionBits(version: number): number {
  let rem = version
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ (((rem >> 11) & 1) * 0x1f25)
  }
  return (version << 12) | rem
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0
    case 1: return r % 2 === 0
    case 2: return c % 3 === 0
    case 3: return (r + c) % 3 === 0
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default: return false
  }
}

function evaluatePenalty(modules: Uint8Array, size: number): number {
  let penalty = 0
  const get = (r: number, c: number) => modules[r * size + c]

  // N1: 5+ consecutive same-color modules in rows and columns
  for (let r = 0; r < size; r += 1) {
    let runVal = get(r, 0)
    let runLen = 1
    for (let c = 1; c < size; c += 1) {
      const v = get(r, c)
      if (v === runVal) {
        runLen += 1
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runVal = v
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c += 1) {
    let runVal = get(0, c)
    let runLen = 1
    for (let r = 1; r < size; r += 1) {
      const v = get(r, c)
      if (v === runVal) {
        runLen += 1
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runVal = v
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = get(r, c)
      if (v === get(r, c + 1) && v === get(r + 1, c) && v === get(r + 1, c + 1)) {
        penalty += 3
      }
    }
  }

  // N3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPatA = (arr: number[], i: number) =>
    arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1
    && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0
  const isPatB = (arr: number[], i: number) =>
    arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 && arr[i + 4] === 1
    && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1

  const line = new Array<number>(size)
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) line[c] = get(r, c)
    for (let i = 0; i <= size - 11; i += 1) {
      if (isPatA(line, i) || isPatB(line, i)) penalty += 40
    }
  }
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) line[r] = get(r, c)
    for (let i = 0; i <= size - 11; i += 1) {
      if (isPatA(line, i) || isPatB(line, i)) penalty += 40
    }
  }

  // N4: Proportion of dark modules
  let dark = 0
  for (let i = 0; i < modules.length; i += 1) dark += modules[i]
  const k = Math.floor(Math.abs((dark * 100) / modules.length - 50) / 5)
  penalty += k * 10

  return penalty
}

export type LocalQrMatrix = {
  version: number
  size: number
  modules: Uint8Array
}

export function encodeLocalQrMatrix(text: string): LocalQrMatrix {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('Nội dung mã QR không được để trống.')
  }
  const bytes = new TextEncoder().encode(text)

  let selected: VersionSpec | null = null
  for (const spec of VERSION_SPECS_M) {
    const [ver, , g1b, g1d, g2b, g2d] = spec
    const totalDataCodewords = g1b * g1d + g2b * g2d
    const countBits = ver <= 9 ? 8 : 16
    const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8)
    if (bytes.length <= maxBytes) {
      selected = spec
      break
    }
  }
  if (!selected) {
    throw new Error('Dữ liệu mã QR vượt quá dung lượng hỗ trợ cục bộ.')
  }

  const [version, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = selected
  const totalDataCodewords = g1Blocks * g1Data + g2Blocks * g2Data
  const countBits = version <= 9 ? 8 : 16

  // Build data bit stream: Mode 0100 (Byte) + char count + payload + terminator + pad bytes
  const bitBuf: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bitBuf.push((val >>> i) & 1)
    }
  }

  pushBits(0b0100, 4)
  pushBits(bytes.length, countBits)
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8)

  const maxBits = totalDataCodewords * 8
  const terminatorLen = Math.min(4, maxBits - bitBuf.length)
  pushBits(0, terminatorLen)
  while (bitBuf.length % 8 !== 0) bitBuf.push(0)

  const dataCodewords = new Uint8Array(totalDataCodewords)
  const byteCount = bitBuf.length / 8
  for (let i = 0; i < byteCount; i += 1) {
    let b = 0
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bitBuf[i * 8 + j]
    dataCodewords[i] = b
  }
  let padToggle = 0
  for (let i = byteCount; i < totalDataCodewords; i += 1) {
    dataCodewords[i] = padToggle === 0 ? 0xec : 0x11
    padToggle ^= 1
  }

  // Split into RS blocks & interleave data + error correction codewords
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0
  for (let b = 0; b < g1Blocks; b += 1) {
    const slice = dataCodewords.subarray(offset, offset + g1Data)
    dataBlocks.push(slice)
    ecBlocks.push(rsComputeRemainder(slice, ecPerBlock))
    offset += g1Data
  }
  for (let b = 0; b < g2Blocks; b += 1) {
    const slice = dataCodewords.subarray(offset, offset + g2Data)
    dataBlocks.push(slice)
    ecBlocks.push(rsComputeRemainder(slice, ecPerBlock))
    offset += g2Data
  }

  const maxDataLen = Math.max(g1Data, g2Data)
  const interleaved: number[] = []
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i])
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const blk of ecBlocks) {
      interleaved.push(blk[i])
    }
  }

  // Construct function matrix
  const size = version * 4 + 17
  const baseModules = new Uint8Array(size * size)
  const isFunction = new Uint8Array(size * size)

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return
    baseModules[r * size + c] = dark ? 1 : 0
    isFunction[r * size + c] = 1
  }

  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4))
        setFn(topR + dr, leftC + dc, dark)
      }
    }
  }

  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFn(6, i, i % 2 === 0)
    setFn(i, 6, i % 2 === 0)
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version - 1]
  for (const cr of centers) {
    for (const cc of centers) {
      const overlapsTopLeft = cr <= 8 && cc <= 8
      const overlapsTopRight = cr <= 8 && cc >= size - 9
      const overlapsBottomLeft = cr >= size - 9 && cc <= 8
      if (overlapsTopLeft || overlapsTopRight || overlapsBottomLeft) continue
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc))
          setFn(cr + dr, cc + dc, dist !== 1)
        }
      }
    }
  }

  // Reserve format info areas (values filled per mask below) + fixed dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFn(8, i, false)
      setFn(i, 8, false)
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    setFn(8, i, false)
    setFn(i, 8, false)
  }
  setFn(4 * version + 9, 8, true)

  // Version information (Versions >= 7)
  if (version >= 7) {
    const vBits = golayVersionBits(version)
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      setFn(a, b, bit)
      setFn(b, a, bit)
    }
  }

  // Place interleaved data bits in 2-column zigzag
  let bitIdx = 0
  const totalBits = interleaved.length * 8
  let upward = true
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx
        if (isFunction[r * size + c]) continue
        let dark = 0
        if (bitIdx < totalBits) {
          const cw = interleaved[bitIdx >>> 3]
          dark = (cw >>> (7 - (bitIdx & 7))) & 1
          bitIdx += 1
        }
        baseModules[r * size + c] = dark
      }
    }
    upward = !upward
  }

  const writeFormatInfo = (target: Uint8Array, mask: number) => {
    // EC Level M indicator bits = 0b00
    const bits = bchFormatBits(0b00, mask)
    for (let i = 0; i <= 5; i += 1) target[i * size + 8] = (bits >>> i) & 1
    target[7 * size + 8] = (bits >>> 6) & 1
    target[8 * size + 8] = (bits >>> 7) & 1
    target[8 * size + 7] = (bits >>> 8) & 1
    for (let i = 9; i < 15; i += 1) target[8 * size + (14 - i)] = (bits >>> i) & 1

    for (let i = 0; i < 8; i += 1) target[8 * size + (size - 1 - i)] = (bits >>> i) & 1
    for (let i = 8; i < 15; i += 1) target[(size - 15 + i) * size + 8] = (bits >>> i) & 1
  }

  // Select optimal mask (0..7)
  let bestMask = 0
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestModules = baseModules
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new Uint8Array(baseModules)
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunction[r * size + c] && maskCondition(mask, r, c)) {
          candidate[r * size + c] ^= 1
        }
      }
    }
    writeFormatInfo(candidate, mask)
    const p = evaluatePenalty(candidate, size)
    if (p < bestPenalty) {
      bestPenalty = p
      bestMask = mask
      bestModules = candidate
    }
  }
  void bestMask

  return { version, size, modules: bestModules }
}

/**
 * Generates an SVG path `d` string + viewBox size (including 4-module quiet zone)
 * for direct local rendering inside React `<svg>`.
 */
export function buildLocalQrSvgSpec(
  text: string,
  quietZoneModules = 4,
): { version: number; moduleCount: number; viewBoxSize: number; pathData: string } {
  const { version, size, modules } = encodeLocalQrMatrix(text)
  const qz = Math.max(4, Math.floor(quietZoneModules))
  const parts: string[] = []
  for (let r = 0; r < size; r += 1) {
    let c = 0
    while (c < size) {
      if (modules[r * size + c] === 1) {
        const start = c
        while (c < size && modules[r * size + c] === 1) c += 1
        const runLen = c - start
        parts.push(`M${start + qz} ${r + qz}h${runLen}v1h-${runLen}z`)
      } else {
        c += 1
      }
    }
  }
  return {
    version,
    moduleCount: size,
    viewBoxSize: size + qz * 2,
    pathData: parts.join(''),
  }
}

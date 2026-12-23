import { parseTenhou, type ParsedTile } from '../../core/tiles'
import { fullWallSize, validateWall, type WallError } from '../../core/wall'

/** A complete wall identifies its own tile set. With a prefix there is no such evidence:
 *  keep the explicit flag, or the caller's fallback (undefined at the link boundary). */
export function resolveSanma<T extends boolean | undefined>(
  wall: ParsedTile[],
  flag: boolean | undefined,
  fallback: T,
): boolean | T {
  if (wall.length === fullWallSize(true)) return true
  if (wall.length === fullWallSize(false)) return false
  return flag ?? fallback
}

/** Decode the board and the rules it was validated under together. Returning a raw flag
 *  separately would let a trainer deal a valid sanma wall under the reader's yonma setting. */
export function decodeLinkedWall(params: URLSearchParams): {
  wall: ParsedTile[]
  sanma?: boolean
  wallError?: WallError
} {
  const value = params.get('sanma')
  const flag = value === null ? undefined : value !== '0'
  const wall = parseTenhou(params.get('wall') ?? '')
  const sanma = resolveSanma(wall, flag, undefined)
  const wallError = validateWall(wall, sanma ? 3 : 4, sanma ?? false)
  // An invalid board can't determine the variant of the fresh deal that replaces it.
  if (wallError) return { wall: [], sanma: flag, wallError }
  return { wall, sanma }
}

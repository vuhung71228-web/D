"use client"

import { useMemo } from "react"
import { getAvatar, svgToDataUrl, type AvatarRequest } from "@/lib/game/avatar/avatar-cache"
import { getAvatar2 } from "@/lib/game/avatar/avatar2"
import { HEROES_BY_ID } from "@/lib/game/data/heroes"

/**
 * Hook that returns an img src for a unit's avatar.
 * Priority: avatarUrl from hero template → avatar2 map → avatar-cache SVG fallback.
 */
export function useAvatar(req: AvatarRequest | null): string | null {
  return useMemo(() => {
    if (!req) return null
    // Ưu tiên avatarUrl có sẵn trong hero template (vd: tướng cướp biển)
    const tpl = HEROES_BY_ID[req.templateId]
    if (tpl?.avatarUrl) return tpl.avatarUrl
    // Thứ hai: avatar2 map (ảnh tĩnh embed base64)
    const static2 = getAvatar2(req.templateId)
    if (static2) return static2
    // Fallback: avatar-cache SVG
    const svg = getAvatar(req)
    return svg ? svgToDataUrl(svg) : null
  }, [req?.templateId, req?.isEnemy]) // eslint-disable-line react-hooks/exhaustive-deps
}

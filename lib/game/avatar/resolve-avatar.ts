import { HEROES_BY_ID } from "@/lib/game/data/heroes"
import { getAvatar, svgToDataUrl } from "@/lib/game/avatar/avatar-cache"
import { getAvatar2 } from "@/lib/game/avatar/avatar2"

/**
 * Synchronously resolves an image src for a hero templateId.
 * Priority: template.avatarUrl -> embedded avatar2 -> procedural SVG avatar-cache.
 */
export function resolveHeroAvatarSrc(templateId: string, isEnemy = false): string | null {
  const tpl = HEROES_BY_ID[templateId]
  if (tpl?.avatarUrl) return tpl.avatarUrl
  const static2 = getAvatar2(templateId)
  if (static2) return static2
  if (!tpl) return null
  const svg = getAvatar({
    templateId: tpl.id,
    name: tpl.name,
    role: tpl.role,
    rarity: tpl.rarity,
    origins: tpl.origins,
    flavor: tpl.flavor,
    isEnemy,
  })
  return svg ? svgToDataUrl(svg) : null
}

/**
 * Returns optimal Tailwind object-fit / object-position classes so every hero
 * portrait aligns cleanly inside both rounded-square and circular frames.
 */
export function getHeroAvatarImgClass(templateId?: string, extra?: string): string {
  const pos = templateId === "h_florenwalker" ? "object-[50%_18%]" : "object-center"
  return extra ? `size-full object-cover ${pos} ${extra}` : `size-full object-cover ${pos}`
}

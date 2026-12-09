# Game v46 — Merged (v45 + v44 Netlify)

## Nguồn gốc
- **Base**: `game_v45_fixed` — chứa toàn bộ bugfix gameplay quan trọng
- **Bổ sung từ**: `game_v44_netlify_fixed` — cấu hình deploy Netlify

## Thay đổi so với v45

### Thêm mới (từ v44)
- `netlify.toml` — cấu hình build & deploy Netlify đầy đủ (NODE_VERSION=22, plugin nextjs)
- `.nvmrc` — chỉ định Node.js 22
- `package.json` — thêm `@netlify/plugin-nextjs: latest` vào devDependencies

### Giữ nguyên từ v45 (không thay đổi)
- Tất cả bugfix gameplay (combat.ts, skills.ts, items.ts, store.tsx)
- globals.css với animation tối ưu hóa performance
- game-shell.tsx với fix useMemo
- combat-screen.tsx với fix memo + hooks order

## Cách deploy lên Netlify
1. Push code lên GitHub
2. Connect repo vào Netlify
3. Build command: `npm run build` (đã có trong netlify.toml)
4. Publish directory: `.next` (đã có trong netlify.toml)
5. Thêm env variables từ `.env.local.example`

---

## Cập nhật v47 — Thêm âm thanh/nhạc (game_v44_music_v2)

### Thay đổi từ music v2

**`hooks/use-sound.ts`** — Audio Engine v5 (viết lại hoàn toàn):
- Drone: đổi sawtooth→sine+triangle, filter cao hơn → âm ấm, không ngang
- Bass: mỗi nốt tạo oscillator riêng có attack rõ, không còn rề rề liên tục
- Drum: thêm snare thật, hi-hat pattern phong phú hơn
- Melody: thêm arpeggio layer cho cả 3 mode (lobby, combat, boss)
- Lobby: có chuyển động âm nhạc thực sự thay vì chỉ drone

**`hooks/use-vfx.ts`** — Tối ưu particle performance:
- GLOBAL_PARTICLE_CAP: 300 → 250
- MAX_PARTICLE_LIFE: 3.0 → 1.8s
- PER_CANVAS_CAP: 60 → 40
- Particle count giảm 50% cho các hiệu ứng nặng (explosion, critical)
- Cheap events (burn/poison/bleed/miss/buff/debuff) skip nếu budget > 60%

**`next.config.mjs`** — Performance config:
- Bật `compress: true`
- Tắt `productionBrowserSourceMaps` (giảm bundle size)
- `optimizePackageImports` cho lucide-react + @radix-ui

# Overnight TODO

This file is the task board and handoff log for OpenClaw overnight coding.

## 2026-05-28 Planning Note

- Request: วางแผนปรับปรุง `query performance` และ `realtime broadcast party` ให้ลื่นขึ้น โดยยังไม่แก้โค้ดทับ worktree ที่กำลังค้างอยู่
- Status: planned
- Owner: MoodsWatch Overnight Agent
- Constraints:
  - worktree ปัจจุบันมีไฟล์ `party`, `discover`, `watchlist`, `profile`, benchmark และ test ถูกแก้อยู่แล้ว จึงหลีกเลี่ยงการแตะ implementation รอบนี้
  - แผนต้องอิงจาก hot path ที่มีอยู่จริงใน `src/features/discover` และ `src/features/party`

### Recommended Plan

1. Baseline และวัดผล
   - ใช้ benchmark/test ที่มีอยู่แล้วใน `src/features/__benchmarks__/queryPerf.bench.js`, `src/features/battle/api/__tests__/battleRemotePerf.test.js`, `src/features/tierlist/api/__tests__/tierlistRemoteQueriesPerf.test.js`, และ `src/features/party/lib/__tests__/partyRemote.test.js`
   - เพิ่ม metric ที่อ่านง่าย: จำนวน Supabase reads ต่อ action, จำนวน broadcast ต่อ phase, latency จาก submit -> remote patch -> store apply
   - นิยามเป้าหมายชัดเจนก่อนลงมือ เช่น ลด room refetch ซ้ำ, ลด transient channel subscribe, ลด loading flicker ใน discover

2. Query performance: ปิดจุด fetch ซ้ำก่อน
   - ต่อยอด React Query layer ที่เริ่มมีแล้วใน `src/features/discover/hooks/useDiscoverResults.js` และ `src/features/discover/hooks/useCatalogTitlesQuery.js`
   - รวม cache key และ invalidation ของ title hydration, discover lane, watchlist/profile overlap ให้เป็น shared query policy เดียว
   - ตรวจ call path ที่ยังโหลดข้อมูลแบบ `fetch by id` ซ้ำใน `discoverCatalogApi`, `partyTemplateApi`, และหน้า list/detail ที่ hydrate titles ซ้ำหลัง mount
   - หาก query ไหนอ่านข้อมูล aggregate ซ้ำบ่อย ให้พิจารณาย้ายเป็น RPC หรือ materialized shape ที่เล็กลงแทน client-side fan-out

3. Party realtime: ลดรอบ `fetch -> update -> refetch -> broadcast`
   - โฟกัส `src/features/party/api/partyRemoteApi.js` และ `src/features/party/api/partyRoomApi.js` ซึ่งมี pattern `fetchPartyRoomRecordById` / `fetchPartyRoomMembers` ซ้ำหลายจุดก่อน broadcast
   - แยก action ออกเป็น 2 กลุ่ม:
     - low-risk local patch: ready toggle, presence, join/leave, chat, skip-vote counter
     - authoritative transition: advance match, reveal, close room, host override
   - สำหรับกลุ่มแรกให้ใช้ optimistic/local patch + compare-and-swap update แล้ว broadcast diff ทันที โดยไม่ refetch เต็มห้องทุกครั้ง
   - สำหรับกลุ่มหลังให้คง refetch เฉพาะจุดที่ state machine ต้องใช้ข้อมูลล่าสุดจริง ๆ

4. Party realtime transport: ทำให้ channel ใช้ซ้ำและ payload เบาลง
   - ใน `src/features/party/api/partyRealtimeApi.js` ตอนนี้ยังมี fallback ไป transient channel เมื่อ registered channel ยังไม่พร้อม; ควรเก็บ queue ชั่วคราวต่อ room เพื่อหน่วงส่งช่วง subscribe กำลังขึ้น แทนการสร้าง channel ชั่วคราวใหม่
   - จัด event contract ให้ชัด: `ROOM_UPDATED` ส่งเฉพาะ diff, `MATCH_ADVANCED` ส่งเฉพาะ field จำเป็น, chat ใช้ payload เล็กและไม่ piggyback room snapshot
   - ทบทวนว่าบาง event ควร batch หรือ coalesce ได้ เช่น presence heartbeat และสมาชิกหลายคน ready ใกล้กัน

5. Store/render smoothing ฝั่ง client
   - ใน `src/features/party/lib/partyRoomStore.js` แยก update path ของ `room`, `members`, `answers`, `chatMessages` ให้ component subscribe เฉพาะ slice ที่ใช้จริง ลด rerender ทั้งหน้าห้อง
   - พิจารณาเพิ่ม event dedupe/idempotency ต่อ `sentAt + type + entity id` เพื่อกัน apply ซ้ำเมื่อมี reconnect
   - จำกัดการ sort/copy array ที่เกิดทุก event โดยเฉพาะ chat และ answers ถ้า throughput ห้องสูงขึ้น

6. Verification หลัง implement
   - Unit/perf tests สำหรับ:
     - registered channel reuse โดยไม่ fallback transient channel บ่อย
     - submit vote/answer/chat แล้วจำนวน query ต่อ action ลดลง
     - room store apply event แล้ว component สำคัญ rerender ลดลง
   - ใช้ `npm run test:unit` และ targeted vitest ของ party/discover เป็นหลักก่อน แล้วค่อย `npm run build`

### Main Risks / Assumptions

- ถ้าไม่มี index หรือ RPC รองรับใน Supabase บางจุด แค่ปรับ client อาจยังไม่พอ ต้องตามด้วย migration/query-plan รอบถัดไป
- logic ของ party room ตอนนี้พึ่ง `updated_at` สำหรับ optimistic concurrency หลายจุด การลด refetch ต้องระวัง race ระหว่าง host/client หลายคน
- ถ้าจะลด broadcast volume มาก ๆ อาจต้องกำหนด source of truth ใหม่ระหว่าง DB row, room snapshot, และ live event stream

## Current Request

- Status: completed
- Branch: perf/query-cache-zero-loading
- Owner: MoodsWatch Overnight Agent
- Request: optimize data query performance, reduce visible loading, add tests, work on a new branch

## Plan

- [x] Planner_Agent: inspect request, git status, affected files, and acceptance checks.
- [x] Developer_Agent: move high-traffic data loads to shared React Query cache with keep-previous-data behavior.
- [x] Developer_Agent: reduce duplicate title hydration on watchlist/profile/discover.
- [x] Tester_Agent: run targeted unit/lint/build checks and benchmark-related verification if available.
- [x] Planner_Agent: write final handoff.

## Handoff Log

Add dated entries below during overnight work.

- 2026-05-25 03:03 ICT - Started branch `perf/query-cache-zero-loading`. Identified highest-impact query churn in `Discover`, `Watchlist`, and `PublicProfile`, where data is fetched via local effects instead of shared React Query cache, causing repeated loading states and low cache reuse.
- 2026-05-25 03:09 ICT - Implemented shared `useCatalogTitlesQuery` hook with stable ID normalization for React Query cache reuse. Migrated `Watchlist` title hydration and `PublicProfile` top-title/overlap hydration to the shared query layer.
- 2026-05-25 03:12 ICT - Reworked `useDiscoverResults` to use React Query with keep-previous-data behavior instead of resetting all four lanes on every search/filter change. This reduces visible loading churn during discover interactions.
- 2026-05-25 03:14 ICT - Verification: targeted unit test passed (`useCatalogTitlesQuery`), targeted eslint passed for touched files, production build passed. Full-repo `npm run lint` still fails on many pre-existing unrelated errors outside the touched files.

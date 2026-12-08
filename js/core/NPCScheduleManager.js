/**
 * NPCScheduleManager.js — Stardew Valley-style autonomous daily routines for Shiomi Cove NPCs.
 * Evaluates dynamic positions and activities based on day, time slot, and weather.
 */
(function (root) {
  'use strict';
  const TS = root.TS;

  const NPCScheduleManager = {
    getSchedule(npcId, day, slot, weather) {
      const data = (TS.Data && TS.Data.npc_schedules && TS.Data.npc_schedules[npcId]) || null;
      if (!data) return null;
      const slotNames = ['morning', 'afternoon', 'evening', 'night'];
      const slotKey = typeof slot === 'number' ? slotNames[slot] || 'morning' : slot;
      const weatherKey = weather === 'rain' ? 'rain' : 'default';
      const schedGroup = (data[weatherKey] && data[weatherKey][slotKey]) || (data.default && data.default[slotKey]);
      return schedGroup || null;
    },

    getActiveNPCsForMap(mapId, day, slot, weather) {
      const data = (TS.Data && TS.Data.npc_schedules) || {};
      const active = [];
      const townNpcs = ['gen', 'bo', 'ume', 'lan', 'rei', 'pip', 'sora', 'hana', 'taro', 'mina', 'ota', 'oka', 'hayashi', 'sunbather'];

      for (const npcId of townNpcs) {
        if (!data[npcId]) continue;
        const s = this.getSchedule(npcId, day, slot, weather);
        if (s && s.map === mapId) {
          active.push({
            id: npcId,
            x: s.x,
            y: s.y,
            dir: s.dir || 'down',
            activity: s.activity,
            dialogue: s.dialogue
          });
        }
      }
      return active;
    }
  };

  TS.NPCScheduleManager = NPCScheduleManager;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));

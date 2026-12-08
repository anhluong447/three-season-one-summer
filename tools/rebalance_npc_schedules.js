const fs = require('fs');

const maps = {
  beach: JSON.parse(fs.readFileSync('data/maps/beach.json', 'utf8')),
  square: JSON.parse(fs.readFileSync('data/maps/square.json', 'utf8')),
  arcade: JSON.parse(fs.readFileSync('data/maps/arcade.json', 'utf8')),
  hotel: JSON.parse(fs.readFileSync('data/maps/hotel.json', 'utf8')),
  library: JSON.parse(fs.readFileSync('data/maps/library.json', 'utf8')),
  rooftop: JSON.parse(fs.readFileSync('data/maps/rooftop.json', 'utf8')),
  home: JSON.parse(fs.readFileSync('data/maps/home.json', 'utf8')),
  cafe: JSON.parse(fs.readFileSync('data/maps/cafe.json', 'utf8')),
  shrine: JSON.parse(fs.readFileSync('data/maps/shrine.json', 'utf8')),
  city: JSON.parse(fs.readFileSync('data/maps/city.json', 'utf8')),
  riverside: JSON.parse(fs.readFileSync('data/maps/riverside.json', 'utf8'))
};

const solidTiles = new Set(['t', 'b', 'k', 'c', 'm', 'w', 'P', 'l', 'd', 'x', 'o', 'T', 'n', ' ']);

function isValidCoord(mapId, x, y) {
  const m = maps[mapId];
  if (!m) return false;
  if (y < 0 || y >= m.rows.length) return false;
  const row = m.rows[y];
  if (x < 0 || x >= row.length) return false;
  const ch = row[x];
  return !solidTiles.has(ch);
}

function findSafeCoord(mapId, preferredX, preferredY) {
  const m = maps[mapId];
  if (isValidCoord(mapId, preferredX, preferredY)) return { x: preferredX, y: preferredY };
  // Search nearest walkable
  for (let r = 1; r < 10; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = preferredX + dx, ny = preferredY + dy;
        if (isValidCoord(mapId, nx, ny)) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  // Fallback to default spawn
  const sp = m.spawns.default || [2, 2];
  return { x: sp[0], y: sp[1] };
}

// Stardew Valley-inspired balanced schedules:
// Central hubs like Square, Beach, Arcade, Cafe, City, Riverside, Shrine feel active and alive!
const newSchedules = {
  gen: {
    default: {
      morning: { map: 'beach', x: 14, y: 9, dir: 'left', activity: 'fishing', dialogue: 'gen_pier' },
      afternoon: { map: 'square', x: 12, y: 9, dir: 'down', activity: 'chatting', dialogue: 'gen_square' },
      evening: { map: 'hotel', x: 7, y: 8, dir: 'up', activity: 'drinking', dialogue: 'gen_hotel' },
      night: { map: 'hotel', x: 3, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'gen_sleep' }
    },
    rain: {
      morning: { map: 'hotel', x: 3, y: 7, dir: 'right', activity: 'indoor_watch', dialogue: 'gen_rain' },
      afternoon: { map: 'arcade', x: 8, y: 9, dir: 'right', activity: 'watching_games', dialogue: 'gen_arcade' },
      evening: { map: 'hotel', x: 7, y: 8, dir: 'up', activity: 'drinking', dialogue: 'gen_hotel' },
      night: { map: 'hotel', x: 3, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'gen_sleep' }
    }
  },
  bo: {
    default: {
      morning: { map: 'square', x: 8, y: 5, dir: 'right', activity: 'gardening', dialogue: 'bo_garden' },
      afternoon: { map: 'square', x: 15, y: 13, dir: 'down', activity: 'tending_flowers', dialogue: 'bo_flowers' },
      evening: { map: 'cafe', x: 5, y: 5, dir: 'up', activity: 'relaxing', dialogue: 'bo_cafe' },
      night: { map: 'hotel', x: 4, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'bo_sleep' }
    },
    rain: {
      morning: { map: 'cafe', x: 5, y: 5, dir: 'up', activity: 'tea_time', dialogue: 'bo_rain_tea' },
      afternoon: { map: 'library', x: 6, y: 10, dir: 'right', activity: 'reading_botany', dialogue: 'bo_reading' },
      evening: { map: 'hotel', x: 6, y: 7, dir: 'down', activity: 'resting', dialogue: 'bo_hotel' },
      night: { map: 'hotel', x: 4, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'bo_sleep' }
    }
  },
  ume: {
    default: {
      morning: { map: 'square', x: 10, y: 8, dir: 'down', activity: 'morning_walk', dialogue: 'ume_walk' },
      afternoon: { map: 'shrine', x: 10, y: 10, dir: 'up', activity: 'praying', dialogue: 'ume_shrine' },
      evening: { map: 'square', x: 14, y: 9, dir: 'left', activity: 'evening_breeze', dialogue: 'ume_evening' },
      night: { map: 'hotel', x: 5, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'ume_sleep' }
    },
    rain: {
      morning: { map: 'hotel', x: 5, y: 7, dir: 'right', activity: 'knitting', dialogue: 'ume_knitting' },
      afternoon: { map: 'cafe', x: 7, y: 7, dir: 'down', activity: 'warm_tea', dialogue: 'ume_warm_tea' },
      evening: { map: 'hotel', x: 5, y: 7, dir: 'right', activity: 'resting', dialogue: 'ume_resting' },
      night: { map: 'hotel', x: 5, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'ume_sleep' }
    }
  },
  hana: {
    default: {
      morning: { map: 'square', x: 16, y: 5, dir: 'down', activity: 'flower_stall', dialogue: 'hana_stall' },
      afternoon: { map: 'square', x: 15, y: 9, dir: 'left', activity: 'selling_flowers', dialogue: 'hana_selling' },
      evening: { map: 'riverside', x: 14, y: 7, dir: 'right', activity: 'gathering_petals', dialogue: 'hana_petals' },
      night: { map: 'hotel', x: 6, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'hana_sleep' }
    },
    rain: {
      morning: { map: 'cafe', x: 8, y: 8, dir: 'up', activity: 'flower_arranging', dialogue: 'hana_cafe' },
      afternoon: { map: 'square', x: 16, y: 5, dir: 'down', activity: 'umbrella_stall', dialogue: 'hana_rain_stall' },
      evening: { map: 'hotel', x: 6, y: 7, dir: 'down', activity: 'reading_flower_book', dialogue: 'hana_reading' },
      night: { map: 'hotel', x: 6, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'hana_sleep' }
    }
  },
  taro: {
    default: {
      morning: { map: 'square', x: 18, y: 10, dir: 'left', activity: 'playing_marbles', dialogue: 'taro_play' },
      afternoon: { map: 'beach', x: 16, y: 9, dir: 'down', activity: 'sandcastles', dialogue: 'taro_beach' },
      evening: { map: 'arcade', x: 6, y: 9, dir: 'up', activity: 'claw_machine', dialogue: 'taro_arcade' },
      night: { map: 'hotel', x: 7, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'taro_sleep' }
    },
    rain: {
      morning: { map: 'arcade', x: 6, y: 9, dir: 'up', activity: 'arcade_games', dialogue: 'taro_rain_arcade' },
      afternoon: { map: 'library', x: 4, y: 8, dir: 'down', activity: 'reading_manga', dialogue: 'taro_manga' },
      evening: { map: 'arcade', x: 6, y: 9, dir: 'up', activity: 'coin_games', dialogue: 'taro_coin' },
      night: { map: 'hotel', x: 7, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'taro_sleep' }
    }
  },
  sora: {
    default: {
      morning: { map: 'square', x: 13, y: 10, dir: 'right', activity: 'street_vending', dialogue: 'sora_square' },
      afternoon: { map: 'city', x: 14, y: 8, dir: 'down', activity: 'trading_goods', dialogue: 'sora_city' },
      evening: { map: 'square', x: 13, y: 9, dir: 'right', activity: 'night_market', dialogue: 'sora_market' },
      night: { map: 'hotel', x: 8, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'sora_sleep' }
    },
    rain: {
      morning: { map: 'arcade', x: 11, y: 9, dir: 'right', activity: 'umbrella_sale', dialogue: 'sora_umbrella' },
      afternoon: { map: 'city', x: 14, y: 8, dir: 'down', activity: 'covered_stall', dialogue: 'sora_covered' },
      evening: { map: 'hotel', x: 8, y: 7, dir: 'down', activity: 'counting_coins', dialogue: 'sora_coins' },
      night: { map: 'hotel', x: 8, y: 5, dir: 'down', activity: 'sleeping', dialogue: 'sora_sleep' }
    }
  },
  lan: {
    default: {
      morning: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'brewing_drip', dialogue: 'lan_brewing' },
      afternoon: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'serving_latte', dialogue: 'lan_latte' },
      evening: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'cleaning_counter', dialogue: 'lan_evening' },
      night: { map: 'city', x: 10, y: 10, dir: 'down', activity: 'closing_stroll', dialogue: 'lan_stroll' }
    },
    rain: {
      morning: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'rainy_drip', dialogue: 'lan_rain_drip' },
      afternoon: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'hot_cappuccino', dialogue: 'lan_rain_capp' },
      evening: { map: 'cafe', x: 9, y: 3, dir: 'down', activity: 'jazz_and_coffee', dialogue: 'lan_jazz' },
      night: { map: 'hotel', x: 4, y: 7, dir: 'down', activity: 'sleeping', dialogue: 'lan_sleep' }
    }
  },
  rei: {
    default: {
      morning: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'fighting_game', dialogue: 'rei_morning' },
      afternoon: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'tournament_prep', dialogue: 'rei_afternoon' },
      evening: { map: 'arcade', x: 7, y: 9, dir: 'up', activity: 'rhythm_game', dialogue: 'rei_evening' },
      night: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'late_night_grind', dialogue: 'rei_night' }
    },
    rain: {
      morning: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'rainy_gaming', dialogue: 'rei_rain' },
      afternoon: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'high_score_chase', dialogue: 'rei_score' },
      evening: { map: 'cafe', x: 6, y: 8, dir: 'right', activity: 'energy_drink', dialogue: 'rei_cafe' },
      night: { map: 'arcade', x: 5, y: 9, dir: 'up', activity: 'all_nighter', dialogue: 'rei_night' }
    }
  },
  pip: {
    default: {
      morning: { map: 'library', x: 8, y: 7, dir: 'down', activity: 'studying_lore', dialogue: 'pip_study' },
      afternoon: { map: 'riverside', x: 16, y: 7, dir: 'down', activity: 'reading_under_willow', dialogue: 'pip_river' },
      evening: { map: 'cafe', x: 4, y: 7, dir: 'right', activity: 'reading_and_tea', dialogue: 'pip_cafe' },
      night: { map: 'library', x: 8, y: 7, dir: 'down', activity: 'late_study', dialogue: 'pip_night' }
    },
    rain: {
      morning: { map: 'library', x: 8, y: 7, dir: 'down', activity: 'rainy_study', dialogue: 'pip_rain' },
      afternoon: { map: 'library', x: 8, y: 7, dir: 'down', activity: 'archiving_tales', dialogue: 'pip_archive' },
      evening: { map: 'cafe', x: 4, y: 7, dir: 'right', activity: 'hot_cocoa', dialogue: 'pip_cocoa' },
      night: { map: 'library', x: 8, y: 7, dir: 'down', activity: 'quiet_reading', dialogue: 'pip_quiet' }
    }
  },
  mina: {
    default: {
      morning: { map: 'city', x: 18, y: 8, dir: 'right', activity: 'boutique_shopping', dialogue: 'mina_boutique' },
      afternoon: { map: 'cafe', x: 10, y: 8, dir: 'left', activity: 'afternoon_parfait', dialogue: 'mina_cafe' },
      evening: { map: 'city', x: 16, y: 8, dir: 'down', activity: 'evening_stroll', dialogue: 'mina_city' },
      night: { map: 'hotel', x: 8, y: 8, dir: 'down', activity: 'hotel_suite', dialogue: 'mina_hotel' }
    },
    rain: {
      morning: { map: 'hotel', x: 8, y: 8, dir: 'down', activity: 'suite_morning', dialogue: 'mina_suite' },
      afternoon: { map: 'cafe', x: 10, y: 8, dir: 'left', activity: 'tea_and_cake', dialogue: 'mina_cake' },
      evening: { map: 'hotel', x: 8, y: 8, dir: 'down', activity: 'rainy_lounge', dialogue: 'mina_lounge' },
      night: { map: 'hotel', x: 8, y: 8, dir: 'down', activity: 'resting', dialogue: 'mina_night' }
    }
  },
  ota: {
    default: {
      morning: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'front_desk', dialogue: 'ota_desk' },
      afternoon: { map: 'square', x: 11, y: 9, dir: 'up', activity: 'town_errands', dialogue: 'ota_errands' },
      evening: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'evening_reception', dialogue: 'ota_reception' },
      night: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'night_clerk', dialogue: 'ota_night' }
    },
    rain: {
      morning: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'front_desk', dialogue: 'ota_rain_desk' },
      afternoon: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'guest_services', dialogue: 'ota_services' },
      evening: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'evening_desk', dialogue: 'ota_evening' },
      night: { map: 'hotel', x: 6, y: 8, dir: 'down', activity: 'night_shift', dialogue: 'ota_night' }
    }
  },
  oka: {
    default: {
      morning: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'shelving_books', dialogue: 'oka_shelving' },
      afternoon: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'library_desk', dialogue: 'oka_desk' },
      evening: { map: 'riverside', x: 12, y: 7, dir: 'up', activity: 'riverside_walk', dialogue: 'oka_walk' },
      night: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'closing_library', dialogue: 'oka_closing' }
    },
    rain: {
      morning: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'shelving_books', dialogue: 'oka_rain_shelving' },
      afternoon: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'reading_corner', dialogue: 'oka_reading' },
      evening: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'cataloging', dialogue: 'oka_catalog' },
      night: { map: 'library', x: 6, y: 6, dir: 'down', activity: 'closing', dialogue: 'oka_closing' }
    }
  },
  hayashi: {
    default: {
      morning: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'managing_arcade', dialogue: 'hayashi_morning' },
      afternoon: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'restocking_prizes', dialogue: 'hayashi_afternoon' },
      evening: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'token_exchange', dialogue: 'hayashi_evening' },
      night: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'closing_arcade', dialogue: 'hayashi_night' }
    },
    rain: {
      morning: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'cleaning_floors', dialogue: 'hayashi_cleaning' },
      afternoon: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'managing_arcade', dialogue: 'hayashi_rain' },
      evening: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'token_counter', dialogue: 'hayashi_token' },
      night: { map: 'arcade', x: 10, y: 9, dir: 'down', activity: 'closing', dialogue: 'hayashi_night' }
    }
  },
  sunbather: {
    default: {
      morning: { map: 'beach', x: 10, y: 9, dir: 'down', activity: 'morning_sunbathing', dialogue: 'sunbather_morning' },
      afternoon: { map: 'beach', x: 10, y: 9, dir: 'down', activity: 'tanning', dialogue: 'sunbather_afternoon' },
      evening: { map: 'cafe', x: 6, y: 6, dir: 'down', activity: 'evening_smoothie', dialogue: 'sunbather_smoothie' },
      night: { map: 'hotel', x: 7, y: 7, dir: 'down', activity: 'hotel_room', dialogue: 'sunbather_sleep' }
    },
    rain: {
      morning: { map: 'cafe', x: 6, y: 6, dir: 'down', activity: 'rainy_tea', dialogue: 'sunbather_rain_tea' },
      afternoon: { map: 'hotel', x: 7, y: 7, dir: 'down', activity: 'indoor_pool', dialogue: 'sunbather_pool' },
      evening: { map: 'hotel', x: 7, y: 7, dir: 'down', activity: 'spa_resting', dialogue: 'sunbather_spa' },
      night: { map: 'hotel', x: 7, y: 7, dir: 'down', activity: 'sleeping', dialogue: 'sunbather_sleep' }
    }
  }
};

// Validate and adjust all coordinates
for (const [nid, sched] of Object.entries(newSchedules)) {
  for (const weather of ['default', 'rain']) {
    for (const [slot, entry] of Object.entries(sched[weather])) {
      const fixed = findSafeCoord(entry.map, entry.x, entry.y);
      entry.x = fixed.x;
      entry.y = fixed.y;
    }
  }
}

// Preserve heroines/kaito schedules if present in existing file
const existing = JSON.parse(fs.readFileSync('data/npc_schedules.json', 'utf8'));
for (const h of ['mira', 'yuki', 'rin', 'kaito']) {
  if (existing[h]) {
    newSchedules[h] = existing[h];
  }
}

fs.writeFileSync('data/npc_schedules.json', JSON.stringify(newSchedules, null, 2), 'utf8');
console.log('Successfully rebalanced data/npc_schedules.json with lively village routines!');

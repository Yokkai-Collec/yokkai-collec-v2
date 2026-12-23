export function DailyArt() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        <linearGradient id="daily-gold" x2=".36" y2="1">
          <stop stopColor="#fffad9" />
          <stop offset=".3" stopColor="#ffe187" />
          <stop offset=".5" stopColor="#ffa615" />
          <stop offset=".63" stopColor="#fff5a8" />
          <stop offset="1" stopColor="#bc5900" />
        </linearGradient>
        <linearGradient id="daily-light" x2=".75" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".5" stopColor="#ffeb8a" />
          <stop offset="1" stopColor="#ffa200" />
        </linearGradient>
        <linearGradient id="daily-metal" x2=".4" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".23" stopColor="#8efaff" />
          <stop offset=".44" stopColor="#4585ff" />
          <stop offset=".55" stopColor="#ddefff" />
          <stop offset=".72" stopColor="#519aff" />
          <stop offset="1" stopColor="#2839a2" />
        </linearGradient>
        <symbol id="daily-star" viewBox="0 0 40 40">
          <path
            fill="currentColor"
            d="M20 0C22 17 23 18 40 20Q22 21 20 40Q18 22 0 20Q18 18 20 0"
          />
        </symbol>
        <symbol id="daily-gem" viewBox="0 0 100 100">
          <path
            fill="url(#daily-gold)"
            stroke="#ffedac"
            strokeWidth="1.5"
            d="M47 4Q50 1 53 4L96 47Q99 50 96 53L53 96Q50 99 47 96L4 53Q1 50 4 47Z"
          />
          <path fill="#fffadc" d="M50 4 30 30 4 50Z" />
          <path fill="#fff6ac" d="M50 4 68 31 96 50Z" />
          <path fill="#ffb309" d="M50 4 32 31 69 31Z" />
          <path fill="#d57200" d="m4 50 28-19v38Z" />
          <path fill="#fff98f" d="M4 50 32 69 50 96Z" />
          <path fill="#e47700" d="M50 96 68 69 96 50Z" />
          <path fill="#ffbd12" d="m68 31 28 19-28 19Z" />
          <path fill="#ffec7f" d="M50 96 32 69H68Z" />
          <path
            fill="url(#daily-light)"
            stroke="#fff9ba"
            d="M31 31H69V69H31Z"
          />
          <path fill="#fff" opacity=".8" d="m31 31 38 1-37 14Z" />
          <path fill="#ffb000" opacity=".65" d="m32 69 37-1V52Z" />
          <use
            href="#daily-star"
            x="14"
            y="12"
            width="38"
            height="38"
            color="white"
          />
        </symbol>
        <symbol id="daily-badge" viewBox="0 0 150 112">
          <g id="daily-wing">
            <path
              d="M56 35 1 17 13 42 23 47 17 47 31 66 40 70 35 71 60 88Z"
              fill="url(#daily-metal)"
            />
            <path
              d="M55 44 6 22 19 39 48 53ZM49 61 24 50 35 63 50 70Z"
              fill="#2045a8"
            />
            <path d="M5 20 54 36 51 41Z" fill="white" />
          </g>
          <use href="#daily-wing" transform="translate(150) scale(-1 1)" />
          <path
            d="M75 5 114 32 107 78 75 107 43 78 36 32Z"
            fill="url(#daily-metal)"
            stroke="#bce9ff"
          />
          <path
            d="M75 14 106 36 100 74 75 97 50 74 44 36Z"
            fill="#091940"
            stroke="#1b49c5"
            strokeWidth="3"
          />
          <path
            d="M75 20 100 38 95 71 75 90 55 71 50 38Z"
            fill="#1541af"
            stroke="#acddff"
          />
          <path d="M75 20V90L55 71 50 38Z" fill="#266bdf" />
          <path
            d="m75 29 8 16 17 3-13 13 3 18-15-9-16 9 4-18-13-13 17-3Z"
            fill="url(#daily-metal)"
            stroke="white"
            strokeWidth="1.5"
          />
          <path
            d="M75 29V55L50 48 67 45ZM75 55 100 48 87 61 90 79Z"
            fill="#efffff"
          />
          <use
            href="#daily-star"
            x="90"
            y="10"
            width="29"
            height="29"
            color="white"
          />
        </symbol>
        <symbol viewBox="0 0 24 24" id="daily-gift">
          <path d="M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C-2 9 8-5 12 9c4-14 14 0 0 0Z" />
        </symbol>
        <symbol viewBox="0 0 24 24" id="daily-cup">
          <path d="M7 3h10v6a5 6 0 0 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 3v5m-4 1h8" />
        </symbol>
        <symbol viewBox="0 0 24 24" id="daily-tick">
          <path d="m5 12 5 5L20 7" strokeWidth="3" />
        </symbol>
        <symbol viewBox="0 0 24 24" id="daily-clock">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </symbol>

        <symbol viewBox="0 0 24 24" id="daily-fire">
          <path
            fill="#ff7327"
            d="M13 1C13 8 4 7 4 15a8 8 0 0 0 16 0c0-3-1-6-3-7q0 3-2 4 2-6-2-11"
          />
          <path
            fill="#ffdd68"
            d="M12 11c0 3-4 4-4 8a4.2 4.2 0 0 0 8-1c0-3-2-3-4-7"
          />
        </symbol>
      </defs>
    </svg>
  );
}

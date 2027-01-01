/*
 * Harness / Model / Effort picker matching Kettu's native AgentModelPicker aesthetic.
 * Vector marks adapted from Kettu (https://github.com/KettuAI/Kettu, AGPL-3.0-only)
 * and upstream open-source brand icons (MIT / Apache-2.0 / CC0).
 */
import { h, span, box } from './vdom.js'
import { t } from './i18n.js'

const DEFAULT_EFFORTS = ['low', 'medium', 'high']

/** @type {Array<[RegExp, {quality:number, speed:number, cost:number}]>} */
const RATING_FAMILIES = [
  [/fable/i, { speed: 1, quality: 5, cost: 5 }],
  [/opus/i, { speed: 2, quality: 5, cost: 4 }],
  [/sonnet/i, { speed: 4, quality: 4, cost: 3 }],
  [/haiku/i, { speed: 5, quality: 3, cost: 1 }],
  [/\bsol\b|-sol\b/i, { speed: 2, quality: 5, cost: 4 }],
  [/astra/i, { speed: 1, quality: 5, cost: 5 }],
  [/terra/i, { speed: 3, quality: 4, cost: 3 }],
  [/luna/i, { speed: 5, quality: 3, cost: 2 }],
  [/deepseek.*(?:reasoner|r1)/i, { speed: 2, quality: 4, cost: 1 }],
  [/deepseek.*(?:flash|chat|v3|v4)/i, { speed: 5, quality: 3, cost: 1 }],
  [/kimi.*turbo/i, { speed: 5, quality: 4, cost: 3 }],
  [/kimi|\bk2\b/i, { speed: 3, quality: 4, cost: 2 }],
  [/qwen.*coder/i, { speed: 4, quality: 4, cost: 2 }],
  [/qwen.*max/i, { speed: 3, quality: 4, cost: 2 }],
  [/glm.*air|glm.*flash/i, { speed: 5, quality: 3, cost: 1 }],
  [/glm/i, { speed: 3, quality: 4, cost: 2 }],
  [/doubao.*code|seed.*code/i, { speed: 4, quality: 4, cost: 1 }],
  [/minimax/i, { speed: 3, quality: 4, cost: 1 }],
  [/codestral|devstral/i, { speed: 4, quality: 4, cost: 1 }],
  [/mistral/i, { speed: 4, quality: 4, cost: 2 }],
  [/flash|lite|turbo/i, { speed: 5, quality: 3, cost: 1 }],
  [/(?:^|[^a-z0-9])(?:carbon|argon|helium)(?:$|[^a-z0-9])/i, { speed: 2, quality: 5, cost: 4 }],
  [/(?:^|[^a-z0-9])neon(?:$|[^a-z0-9])/i, { speed: 3, quality: 4, cost: 3 }],
  [/(?:^|[^a-z0-9])hydrogen(?:$|[^a-z0-9])/i, { speed: 5, quality: 3, cost: 1 }],
  [/gemini/i, { speed: 3, quality: 5, cost: 3 }],
  [/nano/i, { speed: 5, quality: 2, cost: 1 }],
  [/mini/i, { speed: 5, quality: 3, cost: 1 }],
  [/deepseek/i, { speed: 3, quality: 4, cost: 1 }],
  [/qwen|qwq/i, { speed: 3, quality: 4, cost: 2 }],
  [/grok.*fast/i, { speed: 5, quality: 4, cost: 1 }],
  [/grok/i, { speed: 3, quality: 4, cost: 3 }],
  [/codex/i, { speed: 3, quality: 4, cost: 3 }],
  [/gpt-?\d/i, { speed: 3, quality: 5, cost: 4 }],
  [/\bo[1345]\b|(?:^|[-/])o[1345](?:[-]|$)/i, { speed: 2, quality: 5, cost: 4 }]
]

const PI_CORAL = 'M165.29 165.29H517.36V400H400V282.65H165.29Z'
const PI_BLUE = 'M165.29 282.65H282.65V400H400V517.36H282.65V634.72H165.29Z'
const PI_YELLOW = 'M517.36 400H634.72V634.72H517.36Z'
const ANTIGRAVITY_SWOOSH = 'M14.1452 14.6818C14.9937 15.3182 16.2664 14.894 15.0997 13.7273C11.5998 10.3333 12.3421 1 7.99366 1C3.64518 1 4.3876 10.3333 0.887603 13.7273C-0.385123 15 0.993664 15.3182 1.84215 14.6818C5.13002 12.4545 4.9179 8.5303 7.99366 8.5303C11.0694 8.5303 10.8573 12.4545 14.1452 14.6818Z'
const HERMES_MAIN = 'M2250 5084 c-850 -113 -1579 -546 -1860 -1105 -270 -536 -198 -1036 175 -1220 118 -58 162 -64 108 -16 -41 37 -91 122 -118 198 -20 56 -12 61 15 8 22 -43 119 -146 178 -190 34 -24 34 -24 12 -259 -101 -1113 -155 -1310 -356 -1310 -199 0 -302 224 -209 453 30 74 9 59 -60 -42 -116 -172 -100 -438 35 -585 179 -194 504 -105 673 184 38 64 38 64 31 25 -39 -224 -213 -405 -391 -405 -216 0 -394 144 -438 355 -20 97 -29 93 -21 -10 22 -285 159 -457 431 -541 70 -22 71 -22 79 -83 37 -279 468 -309 623 -43 33 56 39 43 18 -40 -42 -159 -109 -290 -202 -389 -46 -49 -46 -49 246 -49 292 0 292 0 354 32 72 37 154 49 142 20 -20 -49 -19 -52 23 -52 36 0 43 4 63 37 32 51 135 174 165 196 57 44 17 -35 -66 -128 -106 -119 -103 -105 -24 -104 69 0 69 0 168 112 115 129 169 177 174 154 2 -9 -5 -28 -15 -44 -19 -29 2 -20 87 37 31 22 469 275 529 307 85 44 75 22 -45 -100 -67 -67 -143 -151 -169 -187 -27 -36 -93 -110 -147 -166 -116 -119 -114 -114 -39 -114 58 0 58 0 110 107 138 284 287 414 576 504 86 27 89 23 12 -19 -185 -102 -340 -258 -422 -426 -80 -162 -80 -166 -12 -166 54 0 54 0 76 59 76 209 370 459 594 505 365 76 736 -140 819 -478 21 -83 22 -86 50 -86 28 0 29 1 22 38 -56 310 -283 536 -601 597 -78 15 -78 15 22 10 327 -14 558 -240 620 -608 11 -66 52 -53 52 17 0 72 21 104 119 180 290 227 355 641 205 1306 -31 136 -39 165 -149 565 -54 197 -122 473 -182 745 -12 52 -44 210 -71 350 -83 425 -145 624 -289 935 -296 639 -1007 1024 -1720 929z m-74 -95 c458 -81 862 -560 995 -1180 22 -102 22 -102 -15 -133 -49 -40 -41 -59 38 -95 62 -29 151 -89 143 -97 -10 -11 -216 102 -226 124 -18 39 -13 70 15 88 39 26 32 98 -11 102 -47 6 -178 -18 -197 -36 -36 -31 -17 -92 28 -92 54 0 34 -100 -37 -181 -28 -33 -54 -58 -56 -55 -8 7 18 48 59 95 50 57 50 85 1 108 -41 20 -38 12 -74 178 -120 556 -472 971 -904 1066 -109 24 -351 14 -445 -19 -10 -3 -12 -2 -5 5 20 21 300 107 405 126 51 9 228 7 286 -4z m1637 -598 c122 -161 370 -757 345 -831 -2 -6 -20 46 -40 114 -88 296 -208 565 -304 683 -23 28 -23 28 -16 -2 4 -16 5 -64 2 -105 -5 -75 -5 -75 -22 -50 -29 40 -22 20 41 -111 74 -158 86 -200 24 -84 -78 143 -133 218 -103 141 15 -42 12 -51 -10 -25 -39 47 -22 -27 41 -188 34 -85 59 -157 56 -159 -3 -3 -8 5 -12 18 -20 65 -128 268 -164 308 -41 45 -41 45 -15 -15 59 -138 135 -327 132 -330 -2 -2 -39 72 -82 163 -109 231 -101 220 -135 188 -34 -33 -36 -33 -143 10 -49 20 -92 34 -94 31 -2 -2 23 -62 57 -133 134 -283 216 -508 355 -979 52 -176 113 -376 134 -443 65 -202 139 -581 154 -787 5 -70 5 -70 -5 -10 -60 368 -116 619 -184 825 -24 74 -81 261 -125 415 -131 453 -229 734 -315 905 -51 100 -95 145 -65 64 16 -41 6 -38 -28 9 -43 61 -103 100 -152 100 -34 0 -40 3 -49 30 -11 30 -11 30 59 24 78 -6 90 20 55 118 -21 59 -11 54 31 -17 54 -91 193 -133 250 -76 34 34 34 34 -11 108 -45 75 -45 75 -4 28 43 -50 59 -59 59 -32 0 14 7 16 40 11 56 -7 53 11 -15 100 -78 103 -68 101 31 -5 99 -107 117 -112 50 -16 -66 94 -51 90 20 -6 59 -80 59 -80 62 -5 2 63 -1 81 -23 124 -14 28 -25 53 -25 57 0 11 79 -80 143 -165z m-1324 8 c33 -39 76 -102 95 -139 36 -68 37 -69 71 -63 33 5 36 4 54 -38 39 -91 39 -93 -9 -69 -32 16 -45 19 -50 10 -5 -8 -17 6 -33 39 -30 59 -98 161 -120 179 -29 25 -42 -64 -18 -121 27 -63 26 -69 -4 -32 -29 36 -33 19 -10 -45 21 -59 19 -61 -12 -15 -15 22 -28 34 -31 27 -3 -10 -7 -10 -18 -1 -26 21 -47 3 -40 -36 8 -43 2 -45 -19 -5 -14 28 -20 30 -70 30 -92 0 -129 71 -73 141 32 39 32 39 9 80 -13 22 -21 42 -19 45 3 2 11 -7 18 -21 12 -22 18 -24 49 -19 47 9 46 6 27 60 -22 65 -21 66 28 9 44 -49 44 -49 85 -21 42 29 49 40 31 51 -10 6 -14 25 -5 25 2 0 31 -32 64 -71z m-408 -107 c53 -71 127 -208 164 -307 27 -72 25 -78 -17 -38 -32 31 -35 16 -19 -94 7 -53 -2 -66 -12 -15 -3 15 -16 54 -29 87 -23 60 -23 60 -28 -15 -5 -75 -5 -75 -43 -7 -46 82 -51 81 -37 -8 11 -68 8 -99 -4 -49 -20 79 -32 94 -65 81 -25 -9 -31 -17 -32 -42 0 -26 -1 -27 -9 -9 -9 23 -77 59 -132 69 -34 6 -58 49 -58 100 0 3 29 19 64 35 56 25 64 31 60 52 -3 15 2 10 14 -13 18 -37 18 -37 52 -9 35 29 35 29 19 89 -18 71 -16 78 7 20 11 -26 21 -38 30 -35 9 3 17 -6 23 -27 9 -30 9 -30 10 18 1 44 -21 141 -44 200 -13 33 28 -8 86 -83z m-945 -54 c-49 -103 -103 -241 -152 -388 -18 -55 -18 -55 -25 13 -4 38 -10 71 -12 74 -12 11 -77 -28 -92 -56 -15 -31 -85 -48 -85 -21 0 27 181 350 196 350 2 0 -23 -54 -57 -121 -33 -67 -58 -123 -55 -126 21 -22 102 56 173 165 71 110 152 222 159 222 1 0 -21 -51 -50 -112z m-430 41 c-100 -112 -195 -280 -315 -559 -63 -148 -39 -43 35 155 7 18 6 19 -11 5 -16 -14 -17 -13 -11 8 4 13 3 22 -3 22 -12 0 -4 25 36 107 21 42 61 87 167 189 143 135 186 166 102 73z m748 -369 c6 -45 6 -45 -19 5 -25 50 -25 50 -25 10 -1 -40 -1 -40 -20 -3 -20 37 -20 37 -72 21 -65 -19 -67 -20 -78 -47 -9 -21 -9 -21 -9 3 -1 24 -58 27 -112 6 -28 -11 -71 44 -63 80 10 46 42 115 53 115 6 0 37 -13 68 -30 69 -35 65 -38 93 73 28 105 39 109 16 5 -31 -131 -31 -121 6 -113 73 15 81 24 113 123 30 93 30 93 36 -55 3 -81 9 -168 13 -193z m-723 261 c-56 -82 -59 -91 -28 -91 19 0 37 17 81 77 59 82 75 93 29 20 -39 -62 -94 -159 -91 -162 15 -12 92 14 103 35 25 44 16 14 -16 -57 -17 -37 -47 -108 -65 -158 -43 -109 -47 -114 -39 -45 6 55 6 55 -19 27 -26 -28 -26 -28 -32 2 -4 17 -11 31 -16 31 -5 0 -6 16 -2 36 17 92 -71 -90 -111 -229 -9 -32 -19 -57 -21 -55 -4 5 38 164 60 225 13 36 13 41 0 36 -23 -9 -84 7 -84 22 0 7 23 59 51 114 50 101 50 101 89 101 36 0 41 4 90 70 63 85 78 86 21 1z m1010 -151 c11 -47 22 -95 24 -107 7 -28 -11 -31 -20 -3 -13 42 -33 50 -119 50 -50 0 -87 5 -94 12 -9 9 -12 7 -13 -12 -1 -40 -49 109 -49 152 0 42 34 45 164 18 48 -11 56 -7 57 28 1 38 24 -25 50 -138z m-123 -520 c21 -47 60 -120 86 -163 55 -94 56 -97 11 -97 -55 0 -118 131 -175 359 -47 192 -48 238 -1 101 21 -63 57 -153 79 -200z m-553 -167 c46 -70 113 -142 164 -177 40 -28 72 -25 225 20 13 4 6 -9 -23 -46 -71 -90 -47 -102 59 -30 73 50 121 72 208 100 74 23 74 23 110 -17 37 -40 37 -40 230 -35 192 4 192 4 193 61 1 56 1 56 20 -5 20 -61 20 -61 102 -73 127 -20 117 0 117 -235 0 -228 -29 -468 -91 -744 -17 -78 -77 -455 -90 -563 -11 -105 -8 -368 5 -400 5 -11 -12 -32 -59 -73 -65 -58 -65 -58 -82 -25 -77 140 -200 288 -263 313 -38 15 -49 15 -172 -4 -291 -46 -418 -37 -486 33 -65 67 -269 456 -317 607 -41 127 -51 505 -10 387 7 -21 40 -67 73 -101 81 -84 84 -100 37 -187 -18 -31 -7 -75 31 -126 25 -33 32 -59 13 -47 -7 4 -9 0 -6 -12 4 -11 9 -32 13 -49 7 -31 54 -89 87 -107 16 -8 18 -7 12 11 -4 14 -2 21 7 21 7 1 27 7 43 15 29 13 27 14 -28 8 -85 -9 -127 37 -76 83 26 23 218 29 241 7 6 -7 7 -13 2 -13 -6 0 -19 -7 -30 -15 -12 -10 4 -7 46 8 75 28 85 49 25 58 -22 3 -80 27 -130 54 -79 41 -95 47 -135 42 -68 -7 -99 33 -75 97 22 57 15 77 -50 146 -90 95 -109 160 -58 203 84 70 106 96 138 159 67 135 25 257 -107 313 -54 22 -47 3 10 -28 45 -25 94 -67 77 -67 -4 0 2 -8 13 -17 12 -10 24 -31 28 -48 7 -29 7 -29 -36 8 -56 48 -106 64 -151 48 -49 -17 -57 -14 -79 29 -37 72 -20 90 95 100 70 5 70 5 35 24 -42 23 -28 32 95 62 39 9 72 18 73 20 2 1 -12 31 -32 66 -32 58 -91 198 -82 198 2 0 20 -26 41 -57z m2200 -400 c34 -17 75 -52 75 -65 0 -13 -71 -9 -115 7 -53 19 -94 18 -151 -1 -57 -19 -106 -6 -83 22 48 58 192 77 274 37z m-2315 -134 c0 -11 5 -30 12 -42 6 -12 12 -34 13 -49 2 -14 12 -40 24 -57 22 -31 7 -51 -39 -51 -32 0 -66 174 -40 205 17 21 30 19 30 -6z m1909 -969 c6 -80 14 -165 17 -190 6 -45 6 -45 -38 -69 -23 -14 -69 -42 -101 -64 -32 -21 -60 -37 -63 -35 -2 3 26 92 62 199 99 291 106 310 109 307 2 -2 8 -68 14 -148z m1461 -424 c12 -127 2 -306 -25 -436 -13 -65 -13 -65 -7 20 17 212 7 507 -21 673 -15 87 -27 165 -26 175 3 40 69 -323 79 -432z m-1400 -52 c22 -96 22 -97 3 -123 -30 -40 -121 -91 -164 -91 -81 0 -146 104 -98 156 17 18 224 153 235 154 1 0 12 -43 24 -96z m-1840 -402 c-44 -275 -176 -451 -337 -452 -63 0 -99 13 -136 48 -45 43 -36 49 66 54 193 8 321 134 394 385 23 80 29 63 13 -35z m1289 35 c44 -91 180 -216 314 -287 26 -14 47 -28 47 -31 0 -35 -580 -345 -601 -321 -3 4 -13 28 -22 53 -8 26 -58 114 -111 197 -113 179 -111 168 -38 175 84 7 113 25 248 158 66 66 124 119 127 119 3 0 20 -28 36 -63z'
const HERMES_DETAIL = 'M1605 3099 c-37 -9 -125 -80 -125 -101 0 -12 22 -9 55 8 30 15 30 15 6 -10 -13 -13 -20 -29 -17 -34 3 -6 0 -13 -6 -15 -10 -4 -10 -6 1 -6 10 -1 10 -7 -4 -27 -16 -25 -16 -26 4 -19 16 5 20 3 15 -9 -3 -9 -1 -16 4 -16 6 0 13 8 16 18 7 20 83 98 90 91 3 -2 -1 -23 -7 -46 -9 -36 -8 -45 6 -61 10 -11 15 -26 12 -35 -12 -29 60 -87 108 -87 60 0 123 55 114 99 -4 21 -2 31 9 35 11 4 13 13 9 27 -7 20 -5 20 44 -6 168 -92 -127 -235 -339 -166 -30 10 -62 16 -70 12 -9 -4 -2 -7 19 -9 23 -2 35 -9 38 -23 4 -14 11 -18 24 -14 11 4 19 2 19 -5 0 -7 7 -10 15 -6 8 3 15 0 15 -6 0 -7 4 -7 14 1 9 7 17 8 20 2 3 -5 15 -7 26 -4 12 3 20 0 20 -7 0 -8 4 -9 13 -3 6 6 35 9 64 8 32 -1 51 3 50 9 -1 6 12 10 30 9 25 -2 31 0 27 12 -5 11 1 15 20 15 18 0 24 4 20 15 -5 11 1 15 22 16 16 0 23 3 17 6 -24 9 -13 23 20 24 27 0 29 2 12 9 -17 7 -16 9 10 10 29 2 29 2 5 9 -25 7 -24 8 8 15 33 8 42 21 20 29 -7 2 7 13 32 25 45 20 45 20 11 21 -28 1 -31 3 -22 15 10 12 8 13 -8 9 -28 -7 -79 6 -63 16 21 13 -214 119 -280 127 -34 4 -55 11 -51 16 7 13 95 2 141 -18 19 -8 37 -12 39 -10 28 28 -185 55 -272 35z'
const CLAUDE_SPARK = 'M 233.96 800.21 L 468.64 668.54 L 472.59 657.10 L 468.64 650.74 L 457.21 650.74 L 417.99 648.32 L 283.89 644.70 L 167.60 639.87 L 54.93 633.83 L 26.58 627.79 L 0 592.75 L 2.74 575.28 L 26.58 559.25 L 60.72 562.23 L 136.19 567.38 L 249.42 575.19 L 331.57 580.03 L 453.26 592.67 L 472.59 592.67 L 475.33 584.86 L 468.72 580.03 L 463.57 575.19 L 346.39 495.79 L 219.54 411.87 L 153.10 363.54 L 117.18 339.06 L 99.06 316.11 L 91.25 266.01 L 123.87 230.09 L 167.68 233.07 L 178.87 236.05 L 223.25 270.20 L 318.04 343.57 L 441.83 434.74 L 459.95 449.80 L 467.19 444.64 L 468.08 441.02 L 459.95 427.41 L 392.62 305.72 L 320.78 181.93 L 288.81 130.63 L 280.35 99.87 C 277.37 87.22 275.19 76.59 275.19 63.62 L 312.32 13.21 L 332.86 6.60 L 382.39 13.21 L 403.25 31.33 L 434.01 101.72 L 483.87 212.54 L 561.18 363.22 L 583.81 407.92 L 595.89 449.32 L 600.40 461.96 L 608.21 461.96 L 608.21 454.71 L 614.58 369.83 L 626.34 265.61 L 637.77 131.52 L 641.72 93.75 L 660.40 48.48 L 697.53 24.00 L 726.52 37.85 L 750.36 72 L 747.06 94.07 L 732.89 186.20 L 705.10 330.52 L 686.98 427.17 L 697.53 427.17 L 709.61 415.09 L 758.50 350.17 L 840.64 247.49 L 876.89 206.74 L 919.17 161.72 L 946.31 140.30 L 997.61 140.30 L 1035.38 196.43 L 1018.47 254.42 L 965.64 321.42 L 921.83 378.20 L 859.01 462.77 L 819.79 530.42 L 823.41 535.81 L 832.75 534.93 L 974.66 504.72 L 1051.33 490.87 L 1142.82 475.17 L 1184.21 494.50 L 1188.72 514.15 L 1172.46 554.34 L 1074.60 578.50 L 959.84 601.45 L 788.94 641.88 L 786.85 643.41 L 789.26 646.39 L 866.26 653.64 L 899.19 655.41 L 979.81 655.41 L 1129.93 666.60 L 1169.15 692.54 L 1192.67 724.27 L 1188.72 748.43 L 1128.32 779.19 L 1046.82 759.87 L 856.59 714.60 L 791.36 698.34 L 782.34 698.34 L 782.34 703.73 L 836.70 756.89 L 936.32 846.85 L 1061.07 962.82 L 1067.44 991.49 L 1051.41 1014.12 L 1034.50 1011.70 L 924.89 929.23 L 882.60 892.11 L 786.85 811.49 L 780.48 811.49 L 780.48 819.95 L 802.55 852.24 L 919.09 1027.41 L 925.13 1081.13 L 916.67 1098.60 L 886.47 1109.15 L 853.29 1103.11 L 785.07 1007.36 L 714.68 899.52 L 657.91 802.87 L 650.98 806.82 L 617.48 1167.70 L 601.77 1186.15 L 565.53 1200 L 535.33 1177.05 L 519.30 1139.92 L 535.33 1066.55 L 554.66 970.79 L 570.36 894.68 L 584.54 800.13 L 592.99 768.72 L 592.43 766.63 L 585.50 767.52 L 514.23 865.37 L 405.83 1011.87 L 320.05 1103.68 L 299.52 1111.81 L 263.92 1093.37 L 267.22 1060.43 L 287.11 1031.11 L 405.83 880.11 L 477.42 786.52 L 523.65 732.48 L 523.33 724.67 L 520.59 724.67 L 205.29 929.40 L 149.15 936.64 L 124.99 914.01 L 127.97 876.89 L 139.41 864.81 L 234.20 799.57 Z'
const CODEX_BLOOM = 'M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z'
const DEEPSEEK_WHALE = 'M48.8354 10.0479C48.3232 9.79199 48.1025 10.2798 47.8032 10.5278C47.7007 10.6079 47.6143 10.7119 47.5273 10.8076C46.7793 11.624 45.9048 12.1597 44.7622 12.0957C43.0923 12 41.666 12.5356 40.4058 13.8398C40.1377 12.2319 39.2476 11.272 37.8926 10.6558C37.1836 10.3359 36.4668 10.0156 35.9702 9.31982C35.6235 8.82373 35.5293 8.27197 35.356 7.72754C35.2456 7.3999 35.1353 7.06396 34.7651 7.00781C34.3633 6.94385 34.2056 7.2876 34.0479 7.57568C33.418 8.75195 33.1733 10.0479 33.1973 11.3599C33.2524 14.312 34.4736 16.6641 36.8999 18.3359C37.1758 18.5278 37.2466 18.7197 37.1597 19C36.9946 19.5757 36.7974 20.1357 36.624 20.7119C36.5137 21.0801 36.3486 21.1597 35.9624 21C34.6309 20.4321 33.481 19.5918 32.4644 18.5757C30.7393 16.8721 29.1792 14.9917 27.2334 13.52C26.7764 13.1758 26.3193 12.856 25.8467 12.5518C23.8618 10.584 26.1069 8.96777 26.627 8.77588C27.1704 8.57568 26.8159 7.8877 25.0591 7.896C23.3022 7.90381 21.6953 8.50391 19.647 9.30371C19.3477 9.42383 19.0322 9.51172 18.7095 9.58398C16.8501 9.22363 14.9199 9.14355 12.9033 9.37598C9.10596 9.80762 6.07275 11.6396 3.84326 14.7681C1.16455 18.5278 0.53418 22.7998 1.30664 27.2559C2.11768 31.9521 4.46582 35.8398 8.07373 38.8799C11.8159 42.0322 16.1255 43.5762 21.041 43.2803C24.0269 43.104 27.3516 42.6963 31.1016 39.4561C32.0469 39.936 33.0396 40.1279 34.686 40.272C35.9546 40.3921 37.1758 40.208 38.1211 40.0078C39.6021 39.688 39.4995 38.2881 38.9639 38.0322C34.623 35.9678 35.5762 36.8081 34.71 36.1279C36.9155 33.4639 40.2402 30.6958 41.54 21.728C41.6426 21.0161 41.5557 20.5679 41.54 19.9917C41.5322 19.6396 41.6108 19.5039 42.0049 19.4639C43.0923 19.3359 44.1479 19.0317 45.1167 18.4878C47.9292 16.9199 49.064 14.3438 49.3315 11.2559C49.3711 10.7837 49.3237 10.2959 48.8354 10.0479ZM24.3262 37.8398C20.1196 34.4639 18.0791 33.3521 17.2358 33.3999C16.4482 33.4482 16.5898 34.3682 16.7632 34.9678C16.9443 35.5601 17.1812 35.9683 17.5117 36.4878C17.7402 36.832 17.8979 37.3442 17.2832 37.728C15.9282 38.584 13.5728 37.4399 13.4624 37.3838C10.7207 35.7358 8.42822 33.5601 6.81348 30.584C5.25342 27.7197 4.34766 24.6479 4.19775 21.3677C4.1582 20.5757 4.38672 20.2959 5.15869 20.1519C6.17529 19.96 7.22314 19.9199 8.23926 20.0718C12.5327 20.7119 16.1885 22.6719 19.2529 25.7759C21.002 27.5439 22.3252 29.6558 23.6885 31.7202C25.1377 33.9121 26.6978 36 28.6831 37.7119C29.3843 38.312 29.9434 38.7681 30.479 39.104C28.8643 39.2881 26.1699 39.3281 24.3262 37.8398Z'
const GEMINI_STAR = 'M12 2C12.4 7.1 16.9 11.6 22 12C16.9 12.4 12.4 16.9 12 22C11.6 16.9 7.1 12.4 2 12C7.1 11.6 11.6 7.1 12 2Z'
const KIMI_K = 'M9.39 13.95L17.82 5.59C17.98 5.43 17.89 5.12 17.68 5.12H13.14L3.92 14.19C3.78 14.33 3.57 14.21 3.57 13.98V5.39C3.57 5.24 3.47 5.12 3.35 5.12H.22C.1 5.12 0 5.24 0 5.39V23.92C0 24.07.1 24.19.22 24.19H3.35C3.47 24.19 3.57 24.07 3.57 23.92V20.14L6.47 17.14C6.54 17.07 6.63 17.06 6.71 17.11L14.24 22.65C15.47 23.48 16.85 23.99 18.25 24.14C18.37 24.15 18.48 24.03 18.48 23.87V20.31C18.48 20.17 18.4 20.06 18.29 20.05C17.47 19.92 16.66 19.6 15.94 19.11L9.42 14.39C9.28 14.3 9.27 14.07 9.39 13.95Z'
const KIMI_DOT = 'M21.72.94C22.95.94 23.95 1.94 23.95 3.17C23.95 4.4 22.95 5.4 21.72 5.4H19.75C19.6 5.4 19.49 5.28 19.49 5.14V3.17C19.49 1.94 20.49.94 21.72.94Z'
const QWEN_PARTS = [
  'M130.06,43.66h-33.37c0-1.42-.37-2.84-1.1-4.11l-4.47-7.74c-1.47-2.54-4.18-4.11-7.12-4.11h-8.93c-2.94,0-5.65,1.57-7.12,4.11l-13.68,23.69c-1.47,2.54-1.47,5.67,0,8.22l4.47,7.74c1.47,2.54,4.18,4.11,7.12,4.11h64.19c2.94,0,5.65-1.57,7.12-4.11l4.47-7.74c1.47-2.54,1.47-5.67,0-8.22l-4.47-7.74c-1.47-2.54-4.18-4.11-7.12-4.11Z',
  'M19.75,83.66l16.68,28.9c-1.23.71-2.27,1.74-3.01,3.01l-4.47,7.74c-1.47,2.54-1.47,5.67,0,8.22l4.47,7.74c1.47,2.54,4.18,4.11,7.12,4.11h27.35c2.94,0,5.65-1.57,7.12-4.11l4.47-7.74c1.47-2.54,1.47-5.67,0-8.22l-32.1-55.59c-1.47-2.54-4.18-4.11-7.12-4.11h-8.93c-2.94,0-5.65,1.57-7.12,4.11l-4.47,7.74c-1.47,2.54-1.47,5.67,0,8.22Z',
  'M109.55,159.19l16.68-28.9c1.23.71,2.64,1.1,4.11,1.1h8.93c2.94,0,5.65-1.57,7.12-4.11l4.47-7.74c1.47-2.54,1.47-5.67,0-8.22l-13.68-23.69c-1.47-2.54-4.18-4.11-7.12-4.11h-8.93c-2.94,0-5.65,1.57-7.12,4.11l-32.1,55.59c-1.47,2.54-1.47,5.67,0,8.22l4.47,7.74c1.47,2.54,4.18,4.11,7.12,4.11h8.93c2.94,0,5.65-1.57,7.12-4.11Z'
]
const CURSOR_MARK = 'M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z'
const OPENCODE_FRAME = 'M384 416H128V96H384V416ZM320 160H192V352H320V160Z'
const OPENCODE_FILL = 'M320 224V352H192V224H320Z'

const ZHIPU_DOTS = [
  [12, 12, 2.0],
  [12, 5.2, 1.35], [16.8, 7.2, 1.35], [18.8, 12, 1.35], [16.8, 16.8, 1.35],
  [12, 18.8, 1.35], [7.2, 16.8, 1.35], [5.2, 12, 1.35], [7.2, 7.2, 1.35],
  [14.6, 8.6, 1.05], [15.4, 12, 1.05], [14.6, 15.4, 1.05], [9.4, 15.4, 1.05],
  [8.6, 12, 1.05], [9.4, 8.6, 1.05]
]

let svgSeq = 0
const nextSvgId = prefix => `${prefix}-${++svgSeq}`

export function availableAgents(catalog) {
  return (catalog?.agents || []).filter(a => !a.state || a.state === 'ready')
}

export function agentLabel(a) {
  const base = a?.name || a?.id || ''
  return a?.harness && a.harness.toLowerCase() !== base.toLowerCase()
    ? `${base} · ${a.harness}`
    : base
}

export function modelDisplayName(catalog, modelId, agentId) {
  if (!modelId) return ''
  const agents = availableAgents(catalog)
  const findIn = list => {
    for (const m of list || []) {
      if (m && typeof m === 'object' && m.id === modelId) return parseModelDisplay(m).title
    }
    return null
  }
  if (agentId) {
    const ag = agents.find(a => a.id === agentId)
    const hit = findIn(ag?.models)
    if (hit) return hit
  }
  for (const a of agents) {
    const hit = findIn(a.models)
    if (hit) return hit
  }
  for (const p of catalog?.providers || []) {
    const hit = findIn(p.models)
    if (hit) return hit
  }
  return parseModelDisplay({ id: modelId, name: modelId }).title
}

export function effortsForModel(catalog, modelId, agentId) {
  if (catalog) {
    const agents = availableAgents(catalog)
    const findIn = list => {
      if (!modelId || !Array.isArray(list)) return null
      for (const m of list) {
        if (m && typeof m === 'object' && m.id === modelId && Array.isArray(m.efforts)) return m.efforts
      }
      return null
    }
    if (agentId) {
      const ag = agents.find(a => a.id === agentId)
      const hit = findIn(ag?.models)
      if (hit) return hit
    }
    for (const a of agents) {
      const hit = findIn(a.models)
      if (hit) return hit
    }
    for (const p of catalog.providers || []) {
      const hit = findIn(p.models)
      if (hit) return hit
    }
    if (agentId) {
      const ag = agents.find(a => a.id === agentId)
      if (Array.isArray(ag?.efforts)) return ag.efforts
    }
  }
  return DEFAULT_EFFORTS
}

function modelRating(id, name) {
  const text = `${id || ''} ${name || ''}`
  const found = RATING_FAMILIES.find(([re]) => re.test(text))
  if (!found) return null
  const [, rating] = found
  const long = /\b1m\b|1m context|\[1m\]/i.test(text)
  return {
    speed: rating.speed,
    quality: rating.quality,
    cost: Math.min(5, rating.cost + (long ? 1 : 0))
  }
}

function formatChannel(seg) {
  if (!seg) return ''
  const lower = seg.toLowerCase()
  if (lower === 'agy-tui') return 'agy TUI'
  if (lower.startsWith('kettu-provider:')) {
    return seg.slice('kettu-provider:'.length).replace(/-[0-9a-f]{6,}$/i, '')
  }
  return seg
}

export function parseModelDisplay(m, fallbackGroup = '') {
  const id = typeof m === 'string' ? m : (m?.id || '')
  const rawName = (typeof m === 'object' && m?.name) ? m.name : id
  const parts = id.split('/').filter(Boolean)
  let title = rawName
  const subParts = []
  const pushSub = value => {
    const clean = formatChannel(String(value || '').trim())
    if (!clean) return
    if (!subParts.some(s => s.toLowerCase() === clean.toLowerCase())) subParts.push(clean)
  }

  if (title.includes(' · ')) {
    const chunks = title.split(' · ').map(s => s.trim()).filter(Boolean)
    if (chunks.length === 2 && !chunks[0].includes('/') && parts.length > 1) {
      // e.g. "Magpie · Claude Opus 5.5"
      pushSub(chunks[0])
      title = chunks[1]
    } else if (chunks.length >= 2) {
      // e.g. "magpie/Gemini 4 Neon · Antigravity"
      title = chunks[0]
      for (const extra of chunks.slice(1)) pushSub(extra)
    }
  }
  if (title.includes('/')) {
    const slash = title.split('/').filter(Boolean)
    for (const prefix of slash.slice(0, -1)) pushSub(prefix)
    title = slash[slash.length - 1]
  }
  if (parts.length > 1) {
    // Preserve provider / route segments in Kettu order: provider · origin · channel
    const routeSegs = parts.slice(0, -1).map(formatChannel).filter(Boolean)
    const merged = []
    const addUnique = value => {
      if (!value) return
      if (!merged.some(s => s.toLowerCase() === value.toLowerCase())) merged.push(value)
    }
    if (routeSegs[0]) addUnique(routeSegs[0])
    for (const s of subParts) addUnique(s)
    for (const s of routeSegs.slice(1)) addUnique(s)
    subParts.length = 0
    subParts.push(...merged)
  }
  if (!subParts.length && fallbackGroup) pushSub(fallbackGroup)

  return {
    id,
    title: title || id,
    subtitle: subParts.join(' · ')
  }
}

export function formatEffortLabel(level) {
  if (!level) return t('effortDefault')
  const map = {
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Xhigh',
    max: 'Max'
  }
  return map[level.toLowerCase()] || level
}

function harnessKey(agent) {
  const s = `${agent?.id || ''} ${agent?.harness || ''} ${agent?.name || ''}`.toLowerCase()
  if (/\bpi\b|^pi[-_:]/.test(s)) return 'pi'
  if (/antigravity/.test(s)) return 'antigravity'
  if (/hermes/.test(s)) return 'hermes'
  if (/claude/.test(s)) return 'claude'
  if (/codex|openai/.test(s)) return 'codex'
  if (/gemini/.test(s)) return 'gemini'
  if (/deepseek/.test(s)) return 'deepseek'
  if (/\bglm\b|zhipu/.test(s)) return 'glm'
  if (/kimi/.test(s)) return 'kimi'
  if (/qwen/.test(s)) return 'qwen'
  if (/opencode/.test(s)) return 'opencode'
  if (/cursor/.test(s)) return 'cursor'
  return 'generic'
}

function modelVendorKey(id, name, harness) {
  const s = `${id || ''} ${name || ''}`.toLowerCase()
  if (/gemini|helium|neon|hydrogen|carbon|argon/.test(s)) return 'gemini'
  if (/claude|sonnet|opus|haiku/.test(s)) return 'claude'
  if (/deepseek/.test(s)) return 'deepseek'
  if (/\bglm\b|zhipu|chatglm/.test(s)) return 'glm'
  if (/gpt|openai|codex|\bo[1345]\b|astra|terra|luna/.test(s)) return 'codex'
  if (/kimi|\bk2\b|moonshot/.test(s)) return 'kimi'
  if (/qwen|qwq/.test(s)) return 'qwen'
  if (harness === 'antigravity') return 'gemini'
  return 'neutral'
}

export function harnessMark(agent, size = 18) {
  const kind = harnessKey(agent)
  if (kind === 'pi') {
    return h('svg', { viewBox: '106 106 588 588', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'var(--brand-pi-coral, #f09082)', d: PI_CORAL }),
      h('path', { fill: 'var(--brand-pi-blue, #4d9abf)', d: PI_BLUE }),
      h('path', { fill: 'var(--brand-pi-yellow, #f1be58)', d: PI_YELLOW }))
  }
  if (kind === 'antigravity') {
    const gid = nextSvgId('ag')
    return h('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true' },
      h('defs', {},
        h('linearGradient', { id: gid, x1: '0%', y1: '100%', x2: '100%', y2: '0%' },
          h('stop', { offset: '0%', 'stop-color': 'var(--brand-antigravity-green, #00b95c)' }),
          h('stop', { offset: '34%', 'stop-color': 'var(--brand-antigravity-yellow, #fbbc04)' }),
          h('stop', { offset: '62%', 'stop-color': 'var(--brand-antigravity-red, #fc413d)' }),
          h('stop', { offset: '100%', 'stop-color': 'var(--brand-antigravity-blue, #3186ff)' }))),
      h('path', { fill: `url(#${gid})`, d: ANTIGRAVITY_SWOOSH }))
  }
  if (kind === 'hermes') {
    return h('svg', { viewBox: '0 0 477 512', width: size, height: size, 'aria-hidden': 'true' },
      h('g', { transform: 'translate(0 512) scale(0.1 -0.1)' },
        h('path', { fill: 'currentColor', d: HERMES_MAIN }),
        h('path', { fill: 'currentColor', d: HERMES_DETAIL })))
  }
  if (kind === 'claude') {
    return h('svg', { viewBox: '0 0 1200 1200', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'var(--brand-claude, #d97757)', d: CLAUDE_SPARK }))
  }
  if (kind === 'codex') {
    const gid = nextSvgId('cdx')
    return h('svg', { viewBox: '2 2 20 20', width: size, height: size, 'aria-hidden': 'true' },
      h('defs', {},
        h('linearGradient', { id: gid, gradientUnits: 'userSpaceOnUse', x1: '12', x2: '12', y1: '3', y2: '21' },
          h('stop', { offset: '0%', 'stop-color': 'var(--brand-codex-1, #7c8cff)' }),
          h('stop', { offset: '50%', 'stop-color': 'var(--brand-codex-2, #4d6bfe)' }),
          h('stop', { offset: '100%', 'stop-color': 'var(--brand-codex-3, #2563eb)' }))),
      h('path', { fill: `url(#${gid})`, d: CODEX_BLOOM }))
  }
  if (kind === 'deepseek') {
    return h('svg', { viewBox: '0 0 50 50', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'var(--brand-deepseek, #4d6bfe)', d: DEEPSEEK_WHALE }))
  }
  if (kind === 'kimi') {
    return h('svg', { viewBox: '-1.5 -0.9 27 27', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'currentColor', d: KIMI_K }),
      h('path', { fill: 'var(--brand-kimi, #3b82f6)', d: KIMI_DOT }))
  }
  if (kind === 'qwen') {
    return h('svg', { viewBox: '17.5 27.7 135.6 135.6', width: size, height: size, 'aria-hidden': 'true' },
      h('g', { fill: 'var(--brand-qwen, #615ced)' }, QWEN_PARTS.map((d, i) => h('path', { key: i, d }))))
  }
  if (kind === 'opencode') {
    return h('svg', { viewBox: '80 80 352 352', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'var(--brand-opencode-fill, #4b5563)', d: OPENCODE_FILL }),
      h('path', { fill: 'var(--brand-opencode-frame, currentColor)', 'fill-rule': 'evenodd', d: OPENCODE_FRAME }))
  }
  if (kind === 'cursor') {
    return h('svg', { viewBox: '0 0 466.73 532.09', width: size, height: size, 'aria-hidden': 'true' },
      h('path', { fill: 'currentColor', d: CURSOR_MARK }))
  }
  // 3-node harness cluster mark
  return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
    h('circle', { cx: '8', cy: '8', r: '3.2', fill: 'currentColor' }),
    h('circle', { cx: '16.5', cy: '12', r: '3.2', fill: 'currentColor' }),
    h('circle', { cx: '8', cy: '16.5', r: '3.2', fill: 'currentColor' }),
    h('path', { d: 'M10.8 9.2l3 1.5M10.8 15.2l3-1.6', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round' }))
}

export function modelVendorMark(id, name, harness, size = 18) {
  const kind = modelVendorKey(id, name, harness)
  if (kind === 'gemini') {
    const gid = nextSvgId('gem')
    return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
      h('defs', {},
        h('linearGradient', { id: gid, x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
          h('stop', { offset: '0%', 'stop-color': 'var(--brand-antigravity-yellow, #fbbc04)' }),
          h('stop', { offset: '33%', 'stop-color': 'var(--brand-antigravity-red, #ea4335)' }),
          h('stop', { offset: '67%', 'stop-color': 'var(--brand-antigravity-blue, #4285f4)' }),
          h('stop', { offset: '100%', 'stop-color': 'var(--brand-antigravity-green, #34a853)' }))),
      h('path', { fill: `url(#${gid})`, d: GEMINI_STAR }))
  }
  if (kind === 'glm') {
    return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
      ZHIPU_DOTS.map(([cx, cy, r], i) => h('circle', {
        key: i, cx, cy, r,
        fill: 'var(--brand-glm, #2563eb)'
      })))
  }
  if (kind === 'claude') return harnessMark({ id: 'claude' }, size)
  if (kind === 'deepseek') return harnessMark({ id: 'deepseek' }, size)
  if (kind === 'codex') return harnessMark({ id: 'codex' }, size)
  if (kind === 'kimi') return harnessMark({ id: 'kimi' }, size)
  if (kind === 'qwen') return harnessMark({ id: 'qwen' }, size)
  return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' },
    h('path', { d: 'M12 2.75 20 7.37v9.26L12 21.25 4 16.63V7.37L12 2.75Z', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linejoin': 'round' }),
    h('path', { d: 'M4 7.37 12 12l8-4.63M12 12v9.25', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round' }))
}

function bulbIcon() {
  return h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.7 10.7c.6.5 1 1.1 1.1 1.8h5.2c.1-.7.5-1.3 1.1-1.8A6 6 0 0 0 12 3Z' }))
}

function lockIcon() {
  return h('svg', { viewBox: '0 0 24 24', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('rect', { x: '5', y: '11', width: '14', height: '10', rx: '2' }),
    h('path', { d: 'M8 11V7a4 4 0 0 1 8 0v4' }))
}

function refreshIcon() {
  return h('svg', { viewBox: '0 0 24 24', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5' }))
}

function checkIcon() {
  return h('svg', { class: 'kmp-check', viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: 'M3.5 8.3l3 3 6-6.3' }))
}

function leftChevIcon() {
  return h('svg', { viewBox: '0 0 12 12', width: 12, height: 12, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: 'M7.5 3L4.5 6l3 3' }))
}

function strengthBars(rating) {
  if (!rating) return null
  const dims = [rating.speed, rating.quality, rating.cost]
  return h('span', { class: 'kmp-bars', 'aria-hidden': 'true' },
    dims.map((val, d) => h('span', { key: d, class: 'kmp-meter' },
      [0, 1, 2, 3, 4].map(k => h('span', {
        key: k,
        class: 'kmp-seg',
        'data-on': k < val ? '' : null
      })))))
}

function buildRailSlots(catalog, activeAgentId) {
  const ready = availableAgents(catalog)
  if (ready.length) {
    const slots = ready.map(a => ({
      id: a.id,
      name: a.name || a.id,
      harness: a.harness || a.name || a.id,
      isProviderFallback: false,
      models: (a.models || []).map(m => typeof m === 'string' ? { id: m, name: m } : m)
    }))
    if (activeAgentId && !slots.some(s => s.id === activeAgentId)) {
      slots.push({ id: activeAgentId, name: activeAgentId, harness: activeAgentId, isProviderFallback: false, models: [] })
    }
    return slots
  }
  const providers = catalog?.providers || []
  if (providers.length) {
    return providers.map(p => ({
      id: p.id,
      name: p.name || p.id,
      harness: p.name || p.id,
      isProviderFallback: true,
      models: (p.models || []).map(m => typeof m === 'string' ? { id: m, name: m } : m)
    }))
  }
  return []
}

export function memberModelPicker(ui, edit, member) {
  const catalog = ui.data.models
  const { ops } = ui
  const catalogPlace = 'catalog-' + member.key
  const botDefaultAgent = member.resolvedModel?.source === 'bot' ? (member.resolvedModel.agent || '') : ''
  const botDefaultModel = member.resolvedModel?.source === 'bot' ? (member.resolvedModel.model || '') : ''
  const botDefaultEffort = member.resolvedModel?.source === 'bot' ? (member.resolvedModel.effort || '') : ''

  const effectiveAgent = edit.agent.trim() || botDefaultAgent || ''
  const effectiveModel = edit.model.trim() || (edit.agent.trim() && edit.agent.trim() !== botDefaultAgent ? '' : botDefaultModel) || ''
  const slots = buildRailSlots(catalog, effectiveAgent)

  if (!edit.picker) {
    edit.picker = {
      viewedAgent: effectiveAgent || slots[0]?.id || '',
      query: '',
      cursor: -1,
      effortOpen: false
    }
  }
  const pk = edit.picker
  if (slots.length && !slots.some(s => s.id === pk.viewedAgent)) {
    pk.viewedAgent = (effectiveAgent && slots.some(s => s.id === effectiveAgent)) ? effectiveAgent : slots[0].id
  }

  const viewedSlot = slots.find(s => s.id === pk.viewedAgent) || slots[0] || null
  const viewedKey = viewedSlot ? harnessKey(viewedSlot) : 'generic'
  const query = (pk.query || '').trim().toLowerCase()

  const rawRows = (viewedSlot?.models || []).map(m => {
    const parsed = parseModelDisplay(m, viewedSlot?.isProviderFallback ? viewedSlot.name : '')
    return {
      ...parsed,
      efforts: Array.isArray(m.efforts) ? m.efforts : null,
      rating: modelRating(parsed.id, parsed.title)
    }
  })

  // Include active custom model row if it belongs to this viewed harness and isn't listed in catalog
  const isCustomActiveInViewed = !!effectiveModel &&
    (!viewedSlot || viewedSlot.isProviderFallback || !effectiveAgent || effectiveAgent === viewedSlot.id) &&
    !rawRows.some(r => r.id === effectiveModel)
  const allRows = isCustomActiveInViewed
    ? [{
        ...parseModelDisplay({ id: effectiveModel, name: effectiveModel }),
        efforts: null,
        rating: modelRating(effectiveModel, effectiveModel),
        custom: true
      }, ...rawRows]
    : rawRows

  const rows = query
    ? allRows.filter(r => `${r.title} ${r.subtitle} ${r.id}`.toLowerCase().includes(query))
    : allRows

  const anyRated = rows.some(r => !!r.rating)
  const isRowSelected = row => {
    if (!effectiveModel || row.id !== effectiveModel) return false
    if (!viewedSlot || viewedSlot.isProviderFallback || !effectiveAgent) return true
    return effectiveAgent === viewedSlot.id
  }

  const pickRow = row => {
    if (!row) return
    const nextAgent = viewedSlot && !viewedSlot.isProviderFallback ? viewedSlot.id : ''
    const matchesBotDefault = nextAgent === botDefaultAgent && row.id === botDefaultModel
    edit.agent = matchesBotDefault ? '' : nextAgent
    edit.model = matchesBotDefault ? '' : row.id
    const nextEfforts = effortsForModel(catalog, row.id, nextAgent || botDefaultAgent)
    if (edit.effort && !nextEfforts.includes(edit.effort)) edit.effort = ''
    pk.query = ''
    pk.cursor = -1
    ui.draw()
  }

  const applyCustomModel = raw => {
    const val = raw.trim()
    if (!val) return
    const nextAgent = viewedSlot && !viewedSlot.isProviderFallback ? viewedSlot.id : edit.agent.trim()
    edit.agent = nextAgent === botDefaultAgent ? '' : nextAgent
    edit.model = val
    const nextEfforts = effortsForModel(catalog, val, nextAgent || botDefaultAgent)
    if (edit.effort && !nextEfforts.includes(edit.effort)) edit.effort = ''
    pk.query = ''
    pk.cursor = -1
    ui.draw()
  }

  const hasOverride = !!(edit.agent.trim() || edit.model.trim() || edit.effort)
  const supportedEfforts = effortsForModel(catalog, effectiveModel, effectiveAgent)
  const effortList = edit.effort && !supportedEfforts.includes(edit.effort)
    ? [...supportedEfforts, edit.effort]
    : supportedEfforts
  const effortUnsupported = supportedEfforts.length === 0 && !edit.effort
  const effortChoices = effortUnsupported ? [] : ['', ...effortList]
  const currentEffortValue = edit.effort || ''
  const shownEffortPill = edit.effort
    ? formatEffortLabel(edit.effort)
    : (botDefaultEffort && supportedEfforts.includes(botDefaultEffort)
        ? formatEffortLabel(botDefaultEffort)
        : t('effortDefault'))

  const highlightedRow = pk.cursor >= 0 && pk.cursor < rows.length ? rows[pk.cursor] : null
  const footerPlaceholder = highlightedRow?.id || effectiveModel || t('pickerSearch')
  const refreshAttrs = ops.attrs(catalogPlace)
  const refreshing = refreshAttrs['aria-busy'] === 'true'

  return h('div', { class: 'kmp', 'data-has-rail': slots.length > 0 ? '' : null },
    // Left vertical Harness rail
    slots.length > 0 && h('div', { class: 'kmp-rail' },
      h('div', { class: 'kmp-rail-list', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': t('pickerHarnesses') },
        slots.map(slot => {
          const isViewed = viewedSlot && slot.id === viewedSlot.id
          const isCurrent = !!effectiveAgent && slot.id === effectiveAgent
          const isBotDef = !!botDefaultAgent && slot.id === botDefaultAgent
          const tip = slot.name + (isBotDef ? ' · ' + t('pickerFollowingDefault') : '')
          return h('button', {
            key: slot.id,
            type: 'button',
            role: 'tab',
            class: 'kmp-rail-btn',
            'aria-selected': String(!!isViewed),
            'data-current': isCurrent ? '' : null,
            'aria-label': slot.name,
            title: tip,
            onclick: () => {
              pk.viewedAgent = slot.id
              pk.query = ''
              pk.cursor = -1
              ui.draw()
            }
          },
            harnessMark(slot, 18))
        }))),

    // Right main pane
    h('div', { class: 'kmp-main' },
      // Top identity header + hoverable Speed/Quality/Cost columns + refresh icon
      h('div', { class: 'kmp-head' },
        h('span', { class: 'kmp-head-id' },
          h('span', { class: 'kmp-head-name clip', title: viewedSlot?.name || t('memberModel') },
            viewedSlot?.name || t('memberModel')),
          hasOverride
            ? span('kmp-head-tag', t('pickerOverrideTag'))
            : (botDefaultAgent && viewedSlot?.id === botDefaultAgent && span('kmp-head-sub', t('pickerFollowingDefault')))),
        h('span', { class: 'kmp-head-end' },
          anyRated && h('span', { class: 'kmp-cols', 'aria-hidden': 'true' },
            span('', t('pickerSpeed')),
            span('', t('pickerQuality')),
            span('', t('pickerCost'))),
          h('button', {
            type: 'button',
            class: 'kmp-refresh' + (refreshing ? ' spinning' : ''),
            ...refreshAttrs,
            'aria-label': t('pickerRefresh'),
            title: t('pickerRefresh'),
            onclick: () => ops.run(catalogPlace, [{ type: 'refresh_catalog' }], '')
          }, refreshIcon()))),

      // Scrollable model listbox
      h('div', { class: 'kmp-list', role: 'listbox', 'aria-label': t('pickerModels') },
        rows.length > 0
          ? rows.map((row, idx) => {
              const selected = isRowSelected(row)
              const active = pk.cursor === idx
              return h('button', {
                key: row.id,
                type: 'button',
                role: 'option',
                class: 'kmp-row',
                'aria-selected': String(selected),
                'data-active': active ? '' : null,
                onclick: () => pickRow(row),
                onpointerenter: () => {
                  if (pk.cursor !== idx) { pk.cursor = idx }
                }
              },
                span('kmp-glyph', modelVendorMark(row.id, row.title, viewedKey, 18)),
                span('kmp-text',
                  span('kmp-title',
                    span('kmp-title-name clip', row.title),
                    selected && checkIcon()),
                  row.subtitle && span('kmp-desc clip', row.subtitle)),
                strengthBars(row.rating))
            })
          : h('div', { class: 'kmp-empty' },
              h('p', { class: 'note' },
                query ? t('pickerNoMatch') : t('modelCatalogUnavailable')))),

      // Effort bar (Kettu MorphEffort style: bulb + Thinking effort on left, compact '< High' pill expanding to all supported English levels)
      h('div', {
        class: 'kmp-effort' + (effortUnsupported ? ' unavail' : ''),
        'data-expanded': pk.effortOpen ? '' : null
      },
        effortUnsupported
          ? [
              h('span', { class: 'kmp-effort-left' },
                span('kmp-effort-icon', lockIcon()),
                span('kmp-effort-label', t('pickerEffort'))),
              span('kmp-effort-unavail', t('effortUnsupported'))
            ]
          : [
              h('span', { class: 'kmp-effort-left' },
                span('kmp-effort-icon', bulbIcon()),
                span('kmp-effort-label', t('pickerEffort'))),
              h('div', { class: 'kmp-effort-right' },
                h('div', { class: 'kmp-effort-capsule' },
                  h('button', {
                    type: 'button',
                    class: 'kmp-effort-compact',
                    'aria-label': t('pickerEffort') + ': ' + shownEffortPill,
                    onclick: e => {
                      e.stopPropagation()
                      pk.effortOpen = !pk.effortOpen
                      ui.draw()
                    }
                  },
                    span('kmp-effort-chev', leftChevIcon()),
                    span('kmp-effort-word', shownEffortPill)),
                  h('div', { class: 'kmp-effort-full', role: 'radiogroup', 'aria-label': t('pickerEffort') },
                    effortChoices.map(level => {
                      const checked = currentEffortValue === level
                      return h('button', {
                        key: level || '__default__',
                        type: 'button',
                        role: 'radio',
                        class: 'kmp-effort-btn',
                        'aria-checked': String(checked),
                        title: formatEffortLabel(level),
                        onclick: e => {
                          e.stopPropagation()
                          edit.effort = level
                          pk.effortOpen = false
                          ui.draw()
                        }
                      }, formatEffortLabel(level))
                    }))))
            ]),

      // Footer filter / custom model ID input with ↑↓ and ↵ keycaps
      h('div', { class: 'kmp-foot' },
        h('input', {
          type: 'text',
          class: 'kmp-foot-input',
          value: pk.query,
          placeholder: footerPlaceholder,
          'aria-label': t('pickerSearch'),
          oninput: e => {
            pk.query = e.target.value
            pk.cursor = 0
            ui.draw()
          },
          onkeydown: e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (rows.length) {
                pk.cursor = pk.cursor < rows.length - 1 ? pk.cursor + 1 : 0
                ui.draw()
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (rows.length) {
                pk.cursor = pk.cursor > 0 ? pk.cursor - 1 : rows.length - 1
                ui.draw()
              }
            } else if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault()
              if (rows.length && pk.cursor >= 0 && rows[pk.cursor]) pickRow(rows[pk.cursor])
              else if (rows.length === 1) pickRow(rows[0])
              else if (pk.query.trim()) applyCustomModel(pk.query)
            } else if (e.key === 'Escape' && pk.query) {
              e.preventDefault()
              e.stopPropagation()
              pk.query = ''
              pk.cursor = -1
              ui.draw()
            }
          }
        }),
        h('span', { class: 'kmp-kbds', 'aria-hidden': 'true' },
          h('kbd', { class: 'kmp-kbd' }, '↑↓'),
          h('kbd', { class: 'kmp-kbd' }, '↵')))))
}

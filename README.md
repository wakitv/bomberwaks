# Bomberwaks

Isang 3D na bomb-arena game sa browser. Dalawang manlalaro ang naglalaban online, at sariling buong screen ang gamit ng bawat isa. Kapag wala kang kalaban, puwede kang maglaro nang solo laban sa bot.

![Isang match habang sumasabog ang mga bomba](docs/screenshot.jpg)

1. [Laruin sa sarili mong computer](#laruin-sa-sarili-mong-computer)
2. [Solo laban sa bot](#solo-laban-sa-bot)
3. [Controls at tunog](#controls-at-tunog)
4. [Ilagay online](#ilagay-online)
5. [Kapag may problema](#kapag-may-problema)
6. [Para sa developer](#para-sa-developer)

## Laruin sa sarili mong computer

Kailangan mo ng [Node.js](https://nodejs.org) na version 22.12 o mas bago.

1. Buksan sa File Explorer ang folder na may `package.json`. I-right-click ang bakanteng bahagi, saka i-click ang **Open in Terminal**.
2. I-install ang mga kailangan ng laro. Isang beses lang ito, at uulitin lang kapag inilipat mo ang folder.

   ```powershell
   npm.cmd install
   ```

3. Patakbuhin ang laro.

   ```powershell
   npm.cmd run dev
   ```

4. Buksan ang <http://localhost:5173> sa dalawang magkatabing window ng browser. Isang manlalaro ang bawat window. Kung mag-isa ka lang, isang window ang buksan mo at i-click ang **Solo vs bot**.
5. Sa unang window, i-click ang **Create private room**. Lalabas ang code na may anim na character.
6. Sa ikalawang window, i-click ang **Join room** at ilagay ang code.
7. I-click ang **Ready** sa parehong window, saka ang **Start match** sa unang window.

Para isara ang laro, bumalik sa terminal at pindutin ang Ctrl+C.

Hinaharang ng karaniwang setting ng PowerShell ang `npm`, kaya `npm.cmd` ang nasa mga hakbang. Sa Mac, Linux at Command Prompt, `npm` ang gamitin.

### Dalawang device sa iisang Wi-Fi

Habang tumatakbo ang laro, hanapin sa terminal ang linyang may `Network`, halimbawa `http://192.168.1.2:5173/`. Buksan ang address na iyon sa phone o sa ibang computer na nasa parehong Wi-Fi. Kung magtanong ang Windows Firewall tungkol sa Node.js, payagan ito.

## Solo laban sa bot

Sa main menu, i-click ang **Solo vs bot** at pumili ng kalaban:

| Bot | Paano maglaro |
| --- | --- |
| **Easy** | Mabagal mag-isip at nagkakamali. Bagay sa unang laro. |
| **Normal** | Hinahabol ka at sinusubukang harangan ang daan mo. |
| **Hard** | Mabilis at maingat. Bihirang mahuli sa bitag. |

- Pareho ang rules, arena at bilis sa online match. Alam lang ng bot ang nakikita rin sa screen.
- Pindutin ang Esc para mag-pause. Kusa ring naka-pause ang laro kapag lumipat ka ng tab.
- Hindi nito kailangan ang game server, kaya makakapaglaro ka kahit tulog pa ang server.

Tao laban sa tao pa rin ang lahat ng online match.

## Controls at tunog

| Device | Galaw | Bomba |
| --- | --- | --- |
| Keyboard | W, A, S, D o arrow keys | Space o Enter |
| Phone o tablet | I-drag ang daliri sa kaliwa | I-tap ang bomba sa kanan |

Kung isang set lang ng keys ang gusto mo, piliin ito sa **Settings**. Nasa **How to play** sa menu ang mga rule at power-up.

May button na loudspeaker sa bawat screen, pati habang naglalaro. I-click ito para lakasan o hinaan ang music at sound effects. Pindutin ang M para i-mute ang lahat, at pindutin ulit para ibalik. Natatandaan ng browser ang huling pinili mo.

## Ilagay online

May dalawang bahagi ang laro, at may libreng plan ang pareho:

- **Page**, sa GitHub Pages. Ito ang binubuksan ng mga manlalaro.
- **Game server**, sa Render. Ito ang nagpapares sa mga manlalaro at nagpapasya sa lahat ng nangyayari sa match.

Sundin ang mga hakbang ayon sa pagkakasunod. Mga address ng repository na `wakitv/bomberwaks` ang nasa mga halimbawa.

### Hakbang 1: I-upload ang code

1. Buksan ang repository sa GitHub Desktop.
2. Maglagay ng maikling paglalarawan sa **Summary**, saka i-click ang **Commit to main**.
3. I-click ang **Push origin**.

Dapat **Public** ang repository, dahil iyon lang ang sinusuportahan ng GitHub Pages sa libreng GitHub account. Para makita o mapalitan ito, buksan ang repository sa github.com, saka ang **Settings** > **General** > **Danger Zone** > **Change visibility**.

### Hakbang 2: I-on ang GitHub Pages

1. Sa github.com, buksan ang repository, saka ang **Settings** > **Pages**.
2. Sa ilalim ng **Build and deployment**, piliin sa **Source** ang **GitHub Actions**.

### Hakbang 3: Gawin ang game server

1. Mag-sign in sa [render.com](https://render.com) gamit ang GitHub account mo.
2. I-click ang **New** > **Blueprint**, saka ang **Connect** sa tabi ng `bomberwaks`. Babasahin ng Render ang mga setting mula sa `render.yaml`.
3. Hihingin ng Render ang `CLIENT_ORIGIN`. Ito ang page na papayagang kumonekta sa server:

   ```text
   https://wakitv.github.io
   ```

4. I-click ang **Deploy Blueprint** at hintaying matapos.
5. Buksan ang service na `bomberwaks` at kopyahin ang address nito, halimbawa `https://bomberwaks.onrender.com`.
6. Buksan ang address na iyon na may `/health` sa dulo. Gumagana ang server kapag may nakasulat na `"status":"ok"`.

### Hakbang 4: Ibigay sa page ang address ng server

1. Sa repository, buksan ang **Settings** > **Secrets and variables** > **Actions**.
2. Buksan ang tab na **Variables**, saka i-click ang **New repository variable**.
3. Sa **Name**, ilagay ang `VITE_SERVER_URL`. Sa **Value**, ilagay ang address ng server mula sa Render, kasama ang `https://`.
4. I-click ang **Add variable**.

### Hakbang 5: I-publish ang page

1. Sa repository, buksan ang **Actions** at i-click ang **Test and publish** sa kaliwa.
2. I-click ang **Run workflow**, saka ang isa pang **Run workflow** sa bumukas na kahon.
3. Kapag may berdeng check na, buksan ang <https://wakitv.github.io/bomberwaks/>.

Para makipaglaro sa kaibigan, i-click ang **Create private room**, saka ang **Copy invite link**, at ipadala ang link. Sa **Quick match** naman, ipapares ka sa susunod na taong naghahanap din ng kalaban.

### Kapag may binago ka sa laro

Ulitin lang ang Hakbang 1. Sinusubukan muna ng GitHub ang code, saka nito ina-update ang page. Kusa ring ina-update ng Render ang server kapag may nagbago rito.

### Mga limitasyon ng libreng server

- Natutulog ang server pagkalipas ng 15 minutong walang gumagamit. Mga isang minuto bago ito magising. Sinasabi iyon ng menu, at kusang kumokonekta ang laro. Habang naghihintay, puwede nang maglaro sa **Solo vs bot**.
- Puwedeng i-restart ng Render ang libreng server anumang oras. Mapuputol ang match na maaabutan nito.
- Nasa Singapore ang server. Kung mas malapit ang mga manlalaro sa ibang region, palitan ang `region` sa `render.yaml` bago ang Hakbang 3. Hindi na ito mababago pagkatapos.

## Kapag may problema

| Nakikita mo | Gawin |
| --- | --- |
| `npm.ps1 cannot be loaded because running scripts is disabled` | Gamitin ang `npm.cmd` sa halip na `npm`. |
| Ayaw tumakbo pagkatapos ilipat ang folder | Patakbuhin ulit ang `npm.cmd install`. |
| `port 3001 is already in use` | May isa pang tumatakbong kopya ng laro. Isara ang terminal nito. |
| "Waking up the server" sa menu | Ginigising pa ang libreng server. Maghintay ng mga isang minuto. |
| "This copy of the game has no server address yet" sa menu | Gawin ang Hakbang 4 at 5. |
| "The game page is not published yet" sa **Actions** | Gawin ang Hakbang 4 at 5. |
| `Get Pages site failed` sa **Actions** | Gawin ang Hakbang 2, saka ang Hakbang 5. |
| Ayaw kumonekta ng page kahit maayos ang `/health` | Dapat tugma ang `CLIENT_ORIGIN` sa Render sa address ng page, at ang `VITE_SERVER_URL` sa GitHub sa address ng server. Kapag binago ang `VITE_SERVER_URL`, ulitin ang Hakbang 5. |

## Para sa developer

| Command | Gamit |
| --- | --- |
| `npm.cmd run dev` | Server sa port 3001 at page sa port 5173. Nag-a-update habang nag-e-edit ka. |
| `npm.cmd test` | Mga unit test at network test |
| `npm.cmd run typecheck` | Type check ng lahat ng bahagi |
| `npm.cmd run build` | Production build ng server at page |
| `npm.cmd run test:e2e` | Nilalaro ang laro sa mga totoong browser. Kailangan ang Google Chrome. |

Kapag online na ang laro, puwede ring patakbuhin ang huling test sa totoong address:

```powershell
$env:E2E_URL = "https://wakitv.github.io/bomberwaks/"; npm.cmd run test:e2e
```

| Folder | Laman |
| --- | --- |
| `shared/` | Mga rule, mensahe at ang simulation ng match, na pareho sa server at page |
| `server/` | Node.js, Express at Socket.IO |
| `client/` | Three.js at Vite: ang 3D na mundo, camera, tunog, menu at ang bot |
| `e2e/` | Mga test sa totoong browser |

Nasa [server/.env.example](server/.env.example) ang mga setting ng server, gaya ng haba ng match, bilang ng lives at tagal ng paghihintay sa nawalan ng koneksyon. Kopyahin ito bilang `server/.env` para sa sarili mong computer. Sa Render, ilagay ang parehong mga pangalan sa **Environment** ng service.

Basahin din ang [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para sa loob ng laro at ang [docs/TEST_REPORT.md](docs/TEST_REPORT.md) para sa resulta ng mga test.

Ginagawa ng code sa project na ito ang lahat ng graphics, tunog at musika. Ang mga font ay Dela Gothic One at Barlow Semi Condensed, na parehong may SIL Open Font License.

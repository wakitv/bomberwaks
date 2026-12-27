# Bomberwaks

Isang 3D na bomb-arena game sa browser. Dalawang manlalaro ang naglalaban online, at sariling buong screen ang gamit ng bawat isa. May sampung character na may kani-kaniyang ability, at isang leaderboard na nakikita ng lahat. Kapag wala kang kalaban, puwede kang maglaro nang solo laban sa bot.

![Isang match habang sumasabog ang mga bomba](docs/screenshot.jpg)

1. [Laruin sa sarili mong computer](#laruin-sa-sarili-mong-computer)
2. [Mga character at ability](#mga-character-at-ability)
3. [Controls at tunog](#controls-at-tunog)
4. [Solo laban sa bot](#solo-laban-sa-bot)
5. [Account at leaderboard](#account-at-leaderboard)
6. [Kapag mahina ang internet](#kapag-mahina-ang-internet)
7. [Ilagay online](#ilagay-online)
8. [Kapag may problema](#kapag-may-problema)
9. [Para sa developer](#para-sa-developer)

## Laruin sa sarili mong computer

Kailangan mo ng [Node.js](https://nodejs.org) na version 22 o 24.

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
7. I-click ang **Ready** sa parehong window. Kusang magsisimula ang match kapag ready na ang dalawa.

Para isara ang laro, bumalik sa terminal at pindutin ang Ctrl+C.

Hinaharang ng karaniwang setting ng PowerShell ang `npm`, kaya `npm.cmd` ang nasa mga hakbang. Sa Mac, Linux at Command Prompt, `npm` ang gamitin.

### Dalawang device sa iisang Wi-Fi

Habang tumatakbo ang laro, hanapin sa terminal ang linyang may `Network`, halimbawa `http://192.168.1.2:5173/`. Buksan ang address na iyon sa phone o sa ibang computer na nasa parehong Wi-Fi. Kung magtanong ang Windows Firewall tungkol sa Node.js, payagan ito.

## Mga character at ability

![Pagpili ng character, na may sampung pagpipilian](docs/characters.jpg)

I-click ang mukha sa tabi ng pangalan mo para pumili ng character. Puwede ka ring magpalit sa lobby. Pare-pareho ang bilis at lives ng lahat. Ability lang ang pinagkaiba nila.

| Character | Ability | Ano ang nagagawa | Cooldown |
| --- | --- | --- | --- |
| Tiger | Sprint | Mas mabilis tumakbo nang 3 segundo | 7 segundo |
| Lion | Roar | Pinapatay ang lahat ng bombang nasa loob ng 2 tile | 20 segundo |
| Alien | Beam | Tumatalon nang hanggang 4 na tile paharap, tagos sa kahit ano | 9 segundo |
| Dragon | Fire breath | Pinagliliyab nang 2.5 segundo ang 4 na tile sa harap nito | 5 segundo |
| Dog | Dig | Naghuhukay ng power-up | 12 segundo |
| Robot | Remote control | Pinapasabog ang lahat ng sarili nitong bomba | 9 segundo |
| Rhino | Charge | Sumusugod nang 4 na tile, tagos sa crate at apoy | 6 segundo |
| Cat | Nine lives | Walang makakasakit dito nang 1 segundo | 35 segundo |
| Panda | Slow beat | Pinababagal nang 3.5 segundo ang kalabang nasa loob ng 6 na tile | 14 segundo |
| Gorilla | Bomb toss | Naghahagis ng bomba nang hanggang 4 na tile paharap, lampas sa kahit ano | 18 segundo |

- Magagamit ang ability 5 segundo pagkasimula ng match. Makikita sa button kung ilang segundo pa ang hihintayin.
- Kapag walang magagawa ang ability sa sandaling iyon, halimbawa kapag walang bombang malapit sa Lion, hindi ito nababawas.
- Habang mas malaki ang tulong ng isang ability, mas mahaba ang cooldown nito. Pinili ang mga cooldown gamit ang libo-libong match ng mga bot. Nasa [docs/TEST_REPORT.md](docs/TEST_REPORT.md) ang resulta.

## Controls at tunog

| Device | Galaw | Bomba | Ability |
| --- | --- | --- | --- |
| Keyboard, kaliwang set | W, A, S, D | Space | E |
| Keyboard, kanang set | Arrow keys | Enter | / o 0 sa numpad |
| Phone o tablet | I-drag ang daliri sa kaliwa | I-tap ang bomba sa kanan | I-tap ang button sa tabi ng bomba |

Kung isang set lang ng keys ang gusto mo, piliin ito sa **Settings**. Nasa **How to play** sa menu ang mga rule at power-up.

Sa phone, imumungkahi ng laro na i-landscape ang screen dahil mas malaki ang arena roon. Puwede pa ring maglaro nang patayo.

May button na loudspeaker sa bawat screen, pati habang naglalaro. I-click ito para lakasan o hinaan ang music at sound effects. Pindutin ang M para i-mute ang lahat, at pindutin ulit para ibalik. Natatandaan ng browser ang huling pinili mo.

## Solo laban sa bot

Sa main menu, i-click ang **Solo vs bot** at pumili ng kalaban:

| Bot | Paano maglaro |
| --- | --- |
| **Easy** | Mabagal mag-isip at nagkakamali. Bagay sa unang laro. |
| **Normal** | Hinahabol ka at sinusubukang harangan ang daan mo. |
| **Hard** | Mabilis at maingat. Bihirang mahuli sa bitag. |

- Pareho ang rules, arena at bilis sa online match. Gumagamit din ng ability ang bot, at alam lang nito ang nakikita rin sa screen.
- Pindutin ang Esc para mag-pause. Kusa ring naka-pause ang laro kapag lumipat ka ng tab.
- Hindi nito kailangan ang game server, kaya makakapaglaro ka kahit tulog pa ang server.

Tao laban sa tao pa rin ang lahat ng online match.

## Account at leaderboard

Walang sign-up at walang password. Naka-save sa mismong browser ang pangalan mo, ang character mo at ang lahat ng nalaro mo.

May dalawang listahan ang **Leaderboard** sa menu:

- **Everyone:** iisang listahan ng top players na nakikita ng lahat ng naglalaro. Ang game server ang nagtatala nito, kaya walang makakapagdagdag ng sariling score. Online match lang laban sa ibang tao ang binibilang.
- **This browser:** lahat ng match sa browser na ito, pati ang laban sa bot. Ikaw lang ang nakakakita nito.

Nauuna ang may pinakamataas na score sa isang match. Kapag pareho ang score, mauuna ang mas maraming panalo.

| Nagawa mo | Points |
| --- | --- |
| Nasirang crate | 10 |
| Nakuhang power-up | 25 |
| Natamaang kalaban | 200 |
| Panalo | 500, at 100 pa sa bawat natirang life |

Mga dapat tandaan:

- Nakikita ng lahat ang pangalang ilalagay mo, kaya mas mabuting palayaw ang gamitin.
- Kapag nagpalit ka ng pangalan, tatanungin ka ng laro kung ikaw pa rin iyon o ibang tao na. May sariling account ang bawat isa, at puwedeng magpalitan sa **This browser** > **Play as**.
- Dalawang manlalaro ang dalawang magkatabing window ng iisang browser, kaya magkaiba ang account nila.
- Bagong account na ang magagamit mo kapag binura mo ang data ng browser o lumipat ka ng device.
- Hindi binibilang ang match kung umalis ang isa sa unang 15 segundo.

## Kapag mahina ang internet

| Nangyari | Ano ang ginagawa ng laro |
| --- | --- |
| Mabagal ang koneksyon | Agad pa ring gumagalaw ang sarili mong character. Lumalabas ang babalang **Your signal is weak**. |
| Saglit na nawala ang signal | Tuloy ang match. Nakatayo lang ang character mo hanggang makabalik ang signal. |
| Naputol ang internet nang mahigit isang segundo | Humihinto ang match para sa dalawang manlalaro, at kusang kumokonekta ulit ang laro. Hanggang 20 segundo ang hihintayin, at makikita ng dalawa kung ilan na lang ang natitira. |
| Nakabalik ka | May bilang na 3 segundo, saka itutuloy ang match sa mismong pinaghintuan, pati ang ability na ginagamit mo. |
| Hindi ka nakabalik | Panalo ang kalaban. |
| Walang internet ang device mo | Sasabihin iyon ng laro. Puwede ka munang maglaro sa **Solo vs bot**. |

Kapag umabot na sa 60 segundo ang kabuuang paghihintay sa iisang manlalaro, tig-5 segundo na lang ang hihintayin sa bawat putol. Dahil dito, hindi ito magagamit na pampatagal.

Layo sa server ang isa sa pinakamalaking sanhi ng lag. Nasa Singapore ang server para malapit ito sa mga manlalaro sa Pilipinas.

## Ilagay online

May tatlong bahagi ang laro, at may libreng plan ang lahat:

- **Page**, sa Vercel. Ito ang binubuksan ng mga manlalaro.
- **Game server**, sa Render. Ito ang nagpapares sa mga manlalaro at nagpapasya sa lahat ng nangyayari sa online match.
- **Database**, sa Upstash. Dito naka-save ang leaderboard ng lahat, dahil nabubura ang laman ng libreng server tuwing natutulog o nagre-restart ito.

Hindi bagay sa Vercel ang game server. Pinuputol ng libreng plan nito ang bawat koneksyon pagkalipas ng limang minuto, at puwedeng mapunta sa magkaibang kopya ng server ang dalawang magkalaban.

Sundin ang mga hakbang ayon sa pagkakasunod.

### Hakbang 1: I-upload ang code

1. Buksan ang repository sa GitHub Desktop.
2. Maglagay ng maikling paglalarawan sa **Summary**, saka i-click ang **Commit to main**.
3. I-click ang **Push origin**.

### Hakbang 2: Ilagay ang page sa Vercel

1. Buksan ang [vercel.com/new](https://vercel.com/new) at mag-sign in gamit ang GitHub account na may-ari ng repository.
2. Sa ilalim ng **Import Git Repository**, i-click ang **Import** sa tabi ng `bomberwaks`. Kung wala ito sa listahan, i-click ang **Adjust GitHub App Permissions** at payagan ang repository.
3. Huwag baguhin ang mga setting. Nasa `vercel.json` na ang mga ito. I-click ang **Deploy** at hintaying matapos.
4. Buksan ang dashboard ng project at kopyahin ang address sa ilalim ng **Domains**, halimbawa `bomberwaks.vercel.app`.

Puwede nang laruin sa address na iyon ang **Solo vs bot**. Para sa online play, ituloy ang susunod na tatlong hakbang.

### Hakbang 3: Gawin ang database sa Upstash

1. Buksan ang [console.upstash.com](https://console.upstash.com) at mag-sign up. Puwede ang GitHub account mo.
2. Sa **Redis**, i-click ang **Create Database**.
3. Ilagay ang `bomberwaks` sa **Database Name** at piliin ang **Singapore** sa **Primary Region**. I-click ang **Next**, piliin ang **Free**, at tapusin ang paggawa.
4. Sa page ng database, hanapin ang **Connect**. Kakailanganin mo sa susunod na hakbang ang dalawang value roon: `UPSTASH_REDIS_REST_URL` at `UPSTASH_REDIS_REST_TOKEN`.

Parang password ang token. Huwag itong ilagay sa code, sa Vercel o sa chat. Sa Render lang ito dapat ilagay.

### Hakbang 4: Gawin ang game server sa Render

1. Mag-sign in sa [render.com](https://render.com) gamit ang GitHub account mo.
2. I-click ang **New** > **Blueprint**, saka ang **Connect** sa tabi ng `bomberwaks`. Babasahin ng Render ang mga setting mula sa `render.yaml`.
3. Tatlong value ang hihingin ng Render:

   | Pangalan | Ilagay |
   | --- | --- |
   | `CLIENT_ORIGIN` | Ang address ng page mula sa Hakbang 2, halimbawa `https://bomberwaks.vercel.app`. Ito lang ang papayagang kumonekta sa server. |
   | `UPSTASH_REDIS_REST_URL` | Ang value mula sa Hakbang 3 |
   | `UPSTASH_REDIS_REST_TOKEN` | Ang value mula sa Hakbang 3 |

4. I-click ang **Deploy Blueprint** at hintaying matapos.
5. Buksan ang service na `bomberwaks` at kopyahin ang address nito, halimbawa `https://bomberwaks.onrender.com`.
6. Buksan ang address na iyon na may `/health` sa dulo. Gumagana ang server kapag may nakasulat na `"status":"ok"`, at gumagana ang database kapag may `"leaderboard":"kept"`.

Kung ayaw mo munang gumawa ng database, `none` ang ilagay sa dalawang huling value. Gagana ang lahat, pero magsisimula sa wala ang leaderboard tuwing magre-restart ang server.

### Hakbang 5: Ibigay sa page ang address ng server

1. Sa Vercel, buksan ang project, saka ang **Environment Variables**.
2. Magdagdag ng variable. Sa **Name**, ilagay ang `VITE_SERVER_URL`. Sa **Value**, ilagay ang address ng server mula sa Render. Piliin ang type na **Config**, dahil hindi ito lihim. I-click ang **Save**.
3. Buksan ang **Deployments**. Sa pinakabagong deployment, i-click ang **⋯** > **Redeploy**, saka ang **Redeploy** sa bumukas na window.
4. Kapag tapos na, buksan ulit ang address sa ilalim ng **Domains**. Dapat "Connected" na ang nakasulat sa menu.

Para makipaglaro sa kaibigan, i-click ang **Create private room**, saka ang **Copy invite link**, at ipadala ang link. Sa **Quick match** naman, ipapares ka sa susunod na taong naghahanap din ng kalaban.

May sariling address ang bawat deployment sa Vercel. Ang nasa ilalim ng **Domains** lang ang ibigay sa iba. Humihingi ng Vercel login ang ibang address, at hindi rin sila tinatanggap ng game server.

### Kapag may binago ka sa laro

Ulitin lang ang Hakbang 1. Kusang ina-update ng Vercel ang page, at ng Render ang server kapag may nagbago rito. Hindi hinihintay ng dalawa ang mga test na pinapatakbo ng GitHub, kaya tingnan din ang resulta sa **Actions** ng repository.

### Mga limitasyon ng libreng server

- Natutulog ang server pagkalipas ng 15 minutong walang gumagamit. Mga isang minuto bago ito magising. Sinasabi iyon ng menu, at kusang kumokonekta ang laro. Habang naghihintay, puwede nang maglaro sa **Solo vs bot**.
- Puwedeng i-restart ng Render ang libreng server anumang oras. Mapuputol ang match na maaabutan nito. Hindi mabubura ang leaderboard dahil nasa database ito.
- Binubura ng Upstash ang libreng database na mga 30 araw nang walang gumagamit. Dalawang beses muna itong mag-e-email, at may backup na puwedeng ibalik. Nagagamit ang database tuwing magigising ang server, kaya sapat na ang may maglaro paminsan-minsan.
- Nasa Singapore ang server. Kung mas malapit ang mga manlalaro sa ibang region, palitan ang `region` sa `render.yaml` bago ang Hakbang 4. Hindi na ito mababago pagkatapos.

<details>
<summary>GitHub Pages sa halip na Vercel</summary>

Puwede ring sa GitHub Pages ilagay ang page. Dapat **Public** ang repository kung libre ang GitHub account.

1. Sa repository, buksan ang **Settings** > **Pages**, at piliin sa **Source** ang **GitHub Actions**.
2. Gawin ang Hakbang 3 at 4, pero `https://wakitv.github.io` ang ilagay sa `CLIENT_ORIGIN`.
3. Buksan ang **Settings** > **Secrets and variables** > **Actions** > **Variables**, i-click ang **New repository variable**, at ilagay ang `VITE_SERVER_URL` at ang address ng server.
4. Buksan ang **Actions** > **Test and publish**, saka i-click ang **Run workflow**. Kapag may berdeng check na, buksan ang <https://wakitv.github.io/bomberwaks/>.

</details>

## Kapag may problema

| Nakikita mo | Gawin |
| --- | --- |
| `npm.ps1 cannot be loaded because running scripts is disabled` | Gamitin ang `npm.cmd` sa halip na `npm`. |
| Ayaw tumakbo pagkatapos ilipat ang folder | Patakbuhin ulit ang `npm.cmd install`. |
| `port 3001 is already in use` | May isa pang tumatakbong kopya ng laro. Isara ang terminal nito. |
| "Waking up the server" sa menu | Ginigising pa ang libreng server. Maghintay ng mga isang minuto. |
| "This copy of the game has no server address yet" sa menu | Gawin ang Hakbang 5. Kailangan ang **Redeploy** pagkatapos ilagay ang `VITE_SERVER_URL`. |
| "The game server does not accept players from this address" sa menu | Buksan ang address na nasa ilalim ng **Domains** sa Vercel. Dapat iyon din ang `CLIENT_ORIGIN` sa **Environment** ng service sa Render. |
| Nagsisimula sa wala ang leaderboard, o "It starts over" ang nakasulat doon | Walang database ang server. Gawin ang Hakbang 3, saka ilagay ang dalawang value sa **Environment** ng service sa Render. |
| `"leaderboard":"unreachable"` sa `/health` | Mali ang isa sa dalawang value ng database, o **Read-Only Token** ang nakopya. Kopyahin ulit ang mga ito mula sa **Connect** ng database. |
| Humihingi ng Vercel login ang page | Address iyon ng isang deployment. Gamitin ang address na nasa ilalim ng **Domains**. |
| "Waking up the server" pa rin pagkalipas ng ilang minuto | Buksan ang address ng server na may `/health` sa dulo. Kung ayaw bumukas, tingnan ang **Logs** ng service sa Render. Kung bumukas, dapat iyon din ang address na nasa `VITE_SERVER_URL` sa Vercel. |

## Para sa developer

| Command | Gamit |
| --- | --- |
| `npm.cmd run dev` | Server sa port 3001 at page sa port 5173. Nag-a-update habang nag-e-edit ka. |
| `npm.cmd test` | Mga unit test at network test |
| `npm.cmd run typecheck` | Type check ng lahat ng bahagi |
| `npm.cmd run build` | Production build ng server at page |
| `npm.cmd run test:e2e` | Nilalaro ang laro sa mga totoong browser. Kailangan ang Google Chrome. |
| `npm.cmd run balance` | Pinaglalaban ang mga bot gamit ang bawat character, at ipinapakita kung gaano kadalas manalo ang bawat isa |

Kapag online na ang laro, puwede ring patakbuhin ang huling test sa totoong address:

```powershell
$env:E2E_URL = "https://bomberwaks.vercel.app/"; npm.cmd run test:e2e
```

| Folder | Laman |
| --- | --- |
| `shared/` | Mga rule, mensahe at ang simulation ng match, na pareho sa server at page |
| `server/` | Node.js, Express at Socket.IO |
| `client/` | Three.js at Vite: ang 3D na mundo, camera, tunog, menu at ang bot |
| `e2e/` | Mga test sa totoong browser |

Nasa `shared/src/rules.ts` ang lahat ng numero ng mga ability at power-up. Nasa [server/.env.example](server/.env.example) ang mga setting ng server, gaya ng database, haba ng match, bilang ng lives at tagal ng paghihintay sa nawalan ng koneksyon. Kopyahin ito bilang `server/.env` para sa sarili mong computer. Sa Render, ilagay ang parehong mga pangalan sa **Environment** ng service.

Basahin din ang [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para sa loob ng laro at ang [docs/TEST_REPORT.md](docs/TEST_REPORT.md) para sa resulta ng mga test.

Ginagawa ng code sa project na ito ang lahat ng graphics, tunog at musika. Ang mga font ay Dela Gothic One at Barlow Semi Condensed, na parehong may SIL Open Font License.

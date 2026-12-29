# Bomberwaks

Isang 3D na bomb-arena game sa browser. May dalawang mode: **1 vs 1**, at **1 vs 3** na may apat na manlalaro sa mas malaking arena. Kita ang arena mula sa itaas, at puwede ring lumipat sa first person, sa mata ng sarili mong animal. Sariling buong screen ang gamit ng bawat isa. May sampung character na may kani-kaniyang ability, tatlong lugar na random na pinaglalaruan at may kani-kaniyang special, at leaderboard na nakikita ng lahat. Kapag walang mahanap na kalaban, puwedeng bot ang pumalit.

![Ang arena mula sa itaas, sa gitna ng isang match](docs/screenshot.jpg)

1. [Laruin sa sarili mong computer](#laruin-sa-sarili-mong-computer)
2. [Mga character at ability](#mga-character-at-ability)
3. [Controls at tunog](#controls-at-tunog)
4. [Mga mode at bot](#mga-mode-at-bot)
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

4. Buksan ang <http://localhost:5173> sa dalawang magkatabing window ng browser. Isang manlalaro ang bawat window. Kung mag-isa ka lang, isang window ang buksan mo, i-click ang **Quick match**, at hintayin ang alok na bot.
5. Sa unang window, piliin ang **1 vs 1** at i-click ang **Create room**. Lalabas ang code na may anim na character.
6. Sa ikalawang window, i-click ang **Join room** at ilagay ang code.
7. I-click ang **Ready** sa parehong window. Kusang magsisimula ang match kapag ready na ang dalawa.

Para isara ang laro, bumalik sa terminal at pindutin ang Ctrl+C.

Hinaharang ng karaniwang setting ng PowerShell ang `npm`, kaya `npm.cmd` ang nasa mga hakbang. Sa Mac, Linux at Command Prompt, `npm` ang gamitin.

### Dalawang device sa iisang Wi-Fi

Habang tumatakbo ang laro, hanapin sa terminal ang linyang may `Network`, halimbawa `http://192.168.1.2:5173/`. Buksan ang address na iyon sa phone o sa ibang computer na nasa parehong Wi-Fi. Kung magtanong ang Windows Firewall tungkol sa Node.js, payagan ito.

## Mga character at ability

![Pagpili ng character, na may sampung pagpipilian](docs/characters.jpg)

I-click ang mukha sa tabi ng pangalan mo para pumili ng character. Puwede ka ring pumili sa lobby. **Isang beses lang puwedeng pumili sa bawat account**, kaya tatanungin ka muna bago ito maging permanente. Pare-pareho ang bilis at lives ng lahat. Ability lang ang pinagkaiba nila.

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

### Itsura kapag lumalakas

![Tatlong itsura ng tiger, at ang apat na uri ng bomba](docs/strength.jpg)

| Kailan | Ano ang makikita |
| --- | --- |
| Umaabot sa 4 o 5 tile ang bomba | Berde ang bomba at apoy |
| Umaabot sa 6 o 7 tile ang bomba | Asul ang bomba at apoy |
| Nakakuha ng 4 na pampalakas | Pilak na armor |
| Nakakuha ng 8 pampalakas | Gintong armor at kalasag |

Pampalakas ang dagdag na bomba, apoy at bilis. Lila pa rin ang Starburst. Itsura lang ang armor at kalasag para makita ng lahat kung sino ang malakas, kaya tinatamaan pa rin ang may suot nito. Ang power-up na **Shield** lang ang sumasalo ng isang tama.

## Controls at tunog

| Device | Galaw | Bomba | Ability |
| --- | --- | --- | --- |
| Keyboard, kaliwang set | W, A, S, D | Space | E |
| Keyboard, kanang set | Arrow keys | Enter | / o 0 sa numpad |
| Phone o tablet | I-drag ang daliri kahit saan sa kaliwang bahagi ng screen | I-tap ang bomba sa kanan | I-tap ang button sa tabi ng bomba |

### Paano basahin ang arena

- Ikaw ang may gintong **YOU** at arrow sa ibabaw. Pangalan at kulay naman ang nasa ibabaw ng iba.
- Kulay kahel ang mga tile na aabutin ng apoy ng bawat bomba. Namumula at kumikislap ang mga ito bago sumabog, kaya umalis agad.
- Kahoy na kahon ang nababasag. Bato (o batong may niyebe) ang hindi.
- May lumulutang na salita kapag may nakuha kang power-up, para alam mo kung ano ang ibinigay nito.

### Dalawang tanaw

Pindutin ang **V** o ang button na mata sa itaas para lumipat ng tanaw habang naglalaro. Nasa **Settings** din ito, sa **View**.

| Tanaw | Paano gumalaw |
| --- | --- |
| **First person** (opsyonal) | Pasulong ang W, Up o pagtulak ng stick pataas. Lumiliko ang kaliwa at kanan, at umaatras ang S o Down nang hindi tumatalikod. |
| **From above** (ito ang nakatakda) | Kita ang buong arena, at ang pinindot mong direksiyon mismo ang pupuntahan mo sa mapa. |

![Ang parehong laro sa first person, may mini-map sa kaliwang itaas](docs/first-person.jpg)

Mga tip sa first person:

- Panatilihing nakapindot ang pasulong, at i-tap ang kaliwa o kanan bago ang kanto. Kusang liliko ang animal mo pagdating sa daan.
- Pagkalagay ng bomba, umatras, saka i-tap ang kaliwa o kanan para lumiko sa kanto.
- I-drag ang mouse o daliri sa arena para tumingin sa paligid.
- Nasa mini-map ang mga bomba, power-up, kalaban, at pulang tile na aabutin ng apoy.

Hindi kailangang eksakto ang pagliko. Kahit maaga o huli nang kaunti ang pindot, liliko pa rin ang player sa pinakamalapit na daan.

Kung isang set lang ng keys ang gusto mo, piliin ito sa **Settings**. Nasa **How to play** sa menu ang mga rule at power-up.

Sa phone, imumungkahi ng laro na i-landscape ang screen dahil mas malaki ang arena roon. Puwede pa ring maglaro nang patayo.

May button na loudspeaker sa bawat screen, pati habang naglalaro. I-click ito para lakasan o hinaan ang music at sound effects. Pindutin ang M para i-mute ang lahat, at pindutin ulit para ibalik. Natatandaan ng browser ang huling pinili mo.

## Mga mode at bot

Piliin ang mode sa main menu bago maghanap ng kalaban o gumawa ng room.

| | 1 vs 1 | 1 vs 3 |
| --- | --- | --- |
| Manlalaro | 2 | 4, kanya-kanya at walang teams |
| Arena | 13 × 11 tile | 19 × 15 tile |
| Haba ng match | 3 minuto | 4 minuto |
| Panalo | Huling matira, o may pinakamaraming lives kapag naubos ang oras | Pareho |

May tatlong lugar na puwedeng paglaruan: **Lantern Island**, **Sunny Beach** at **Frosty Peak**. Random itong pinipili ng server sa bawat match, kaya pareho ang nakikita ng lahat ng manlalaro. Sa rematch, laging ibang lugar ang kasunod. May sariling special ang bawat isa:

| Lugar | Special |
| --- | --- |
| Lantern Island | **Tunnel** sa gitna ng mga gilid. Pumasok sa isang dulo at lalabas ka sa kabila. Hindi nakakalusot ang apoy, at sarado ang tunnel kapag may bomba sa kabilang dulo. |
| Sunny Beach | **Tubig.** Mas mabagal ang lakad dito, pero hanggang sa tubig lang ang apoy. Tinatamaan pa rin ang nakatayo mismo sa tubig. |
| Frosty Peak | **Yelo.** Mas mabilis ang lakad ng lahat dito. |

Pareho ang layo ng lahat ng manlalaro sa mga special, at marunong ding gumamit nito ang mga bot. Nasa panimulang tile ng bawat isa ang logo ng animal niya.

![Lantern Island, Sunny Beach at Frosty Peak](docs/places.jpg)

Sa **1 vs 3**, puwede mong panoorin ang natitirang manlalaro kapag natalo ka na. Natatapos agad ang match kapag puro bot na lang ang natira.

### Rematch

Kapag may pumindot ng **Rematch**, may 15 segundo ang ibang tao para tanggapin ito. Nakikita ng lahat kung ilang segundo na lang ang natitira.

- **Tinanggap ng lahat:** magsisimula agad ang bagong match.
- **May hindi tumanggap, o umalis ang kalaban sa 1 vs 1:** isasara ang room, at kusang babalik sa main menu ang mga naiwan.
- **May bumalik sa lobby:** sa lobby rin pupunta ang mga naghihintay.
- **Bot ang kalaban:** tinatanggap nito agad ang rematch.

### Paanyaya sa Quick match

Kapag may naghanap sa **Quick match**, may lalabas na paanyaya sa lahat ng online na hindi naglalaro, gaya ng "Ana wants to play 1 vs 1".

- May 10 segundo para pindutin ang **Accept**. Pagkatapos noon, kusa itong nawawala.
- Kapag may tumanggap at kumpleto na ang players, magsisimula agad ang match. Hindi na kailangan ang **Ready**.
- Sa **1 vs 1**, ang unang tumanggap ang makakalaban. Sa **1 vs 3**, sasali sa grupo ang tumanggap, at bot ang pupuno kapag may kulang pa rin.
- Kapag **Not now**, hindi ka aanyayahan ng taong iyon sa loob ng isang minuto.
- Lumalabas ito sa main menu, at sa lobby ng Quick match kapag puro bot ang kasama mo. Walang paanyaya sa mga nasa match o nasa room na may code.

### Kapag walang mahanap na kalaban

Pagkalipas ng 10 segundo sa **Quick match**, tinitingnan ng laro kung may iba pang nakabukas ang laro:

- **Walang ibang online:** papasok agad ang bot at magsisimula ang match.
- **May ibang online:** maghihintay pa ang laro, dahil baka sumali sila.

Ito ang mangyayari kapag may ibang online:

1. Pagdating ng 15 segundo, itatanong ng laro kung gusto mong maglaro kasama ang bot.
2. Kapag **Yes**, magsisimula agad ang match. Sa **1 vs 3**, kasama rin ang ibang taong naghihintay, at bot ang pupuno sa kulang.
3. Kapag **No, keep searching**, tuloy ang paghahanap. Kapag wala pa ring dumating pagdating ng 30 segundo, o kung wala kang pinili, kusang papasok ang bot at magsisimula ang match. Mas maaga itong papasok kung umalis na ang lahat ng ibang online.

Binibilang na online ang lahat ng nakabukas ang laro, kahit nasa menu o nasa ibang match.

- May 20 bot na nakahanda na, dalawa sa bawat character. May apat na numero sa dulo ng pangalan nila, gaya ng `Kulas0321`. Walang nakasulat na "Bot" sa tabi nito sa match at sa leaderboard.
- Naka-save sa database ang bawat bot: ang pangalan, character, mga score at bilang ng laro nito.
- Salitan sila sa paglalaro. Sa bawat bagong paghahanap, ang bakanteng bot na may pinakakaunting laro ang papasok. Sa rematch, pareho pa rin ang kalaban.
- Kapag naglalaro na ang lahat ng bot at kulang pa ang players, gagawa ang server ng bago. Mase-save rin ito at sasali sa salitan.
- Madaling talunin ang lahat ng bot. Mabagal silang mag-isip at umiwas, bihira silang umatake sa tao, at minsan ay tinatamaan sila ng sarili nilang bomba. Pareho ang rules at bilis nila sa tao, at alam lang nila ang nakikita rin sa screen.
- Walang bot sa room na may code. Kailangang kumpleto ang 2 o 4 na tao bago magsimula ang match.
- Sa game server tumatakbo ang bawat match, kaya kailangan ng internet kahit bot ang kalaban.

## Account at leaderboard

Sa unang bukas ng laro, may mungkahing pangalan na agad, gaya ng `james2027`. I-click ang dice sa tabi ng pangalan para sa ibang mungkahi, o mag-type ng sarili mong pangalan.

**Permanente ang pangalan at ang character.** Tatanungin ka muna ng laro, at kapag kinumpirma mo, hindi na ito mapapalitan. Kung gusto mo ng ibang pangalan o character, i-click ang button na may dalawang tao sa tabi ng pangalan (**Accounts**) para gumawa ng bagong account. Hanggang **tatlong account** ang puwede sa isang browser, at doon ka rin magpapalit-palit sa mga ito.

Walang sign-up at walang password. Naka-save sa mismong browser ang pangalan mo, ang character mo at ang lahat ng nalaro mo.

Magkahiwalay ang leaderboard ng **2 players** at **4 players**. May dalawang listahan ang bawat isa:

- **Everyone:** iisang listahan ng top 100 players na nakikita ng lahat ng naglalaro. Ang game server ang nagtatala nito, kaya walang makakapagdagdag ng sariling score. Binibilang din ang match laban sa bot, at may sariling puwesto rito ang mga bot.
- **This browser:** ang mga match na nilaro sa browser na ito. Ikaw lang ang nakakakita nito.

Naiipon ang score. Tuwing matatapos ka ng match, panalo man o talo, idinadagdag ang score mo roon sa kabuuan mo, kaya umaakyat sa ranking ang laging naglalaro. Kapag pareho ang kabuuan, mauuna ang mas maraming panalo.

Nagsimula sa dati nilang pinakamataas na score ang mga nasa leaderboard na bago nagkaroon ng ipon.

| Nagawa mo | Points |
| --- | --- |
| Nasirang crate | 10 |
| Nakuhang power-up | 25 |
| Natamaang kalaban | 200 |
| Panalo | 500, at 100 pa sa bawat natirang life |

Mga dapat tandaan:

- Nakikita ng lahat ang pangalang ilalagay mo, kaya mas mabuting palayaw ang gamitin.
- May sariling score ang bawat account. Puwede ring magpalit ng account sa leaderboard, sa **This browser** > **Play as**.
- Ang page mismo ang nagbabantay sa limit na tatlo at sa permanenteng pangalan, hindi ang server. Makakagawa pa rin ng bagong account ang gumamit ng ibang browser o nagbura ng data nito.
- Dalawang manlalaro ang dalawang magkatabing window ng iisang browser, kaya magkaiba ang account nila.
- Bagong account na ang magagamit mo kapag binura mo ang data ng browser o lumipat ka ng device.
- Sa **1 vs 1**, hindi binibilang ang match kung umalis ang isa sa unang 15 segundo.

## Kapag mahina ang internet

| Nangyari | Ano ang ginagawa ng laro |
| --- | --- |
| Mabagal ang koneksyon | Agad pa ring gumagalaw ang sarili mong character. Lumalabas ang babalang **Your signal is weak**. |
| Naputol ang signal nang wala pang kalahating segundo | Tuloy ang lakad mo at ng kalaban sa screen, kaya halos hindi ito mapapansin. |
| Mas matagal na nawala ang signal | Tuloy ang match. Nakatayo lang ang character mo hanggang makabalik ang signal. |
| Naputol ang internet nang mahigit isang segundo | Humihinto ang match para sa lahat, at kusang kumokonekta ulit ang laro. Hanggang 20 segundo ang hihintayin, at makikita ng lahat kung ilan na lang ang natitira. |
| Nakabalik ka | May bilang na 3 segundo, saka itutuloy ang match sa mismong pinaghintuan, pati ang ability na ginagamit mo. |
| Hindi ka nakabalik | Talo ka. Sa **1 vs 1**, panalo ang kalaban. Sa **1 vs 3**, itutuloy ng iba ang match. |
| Walang internet ang device mo | Sasabihin iyon ng laro, at kusa itong kokonekta kapag may internet na. |

Kapag umabot na sa 60 segundo ang kabuuang paghihintay sa iisang manlalaro, tig-5 segundo na lang ang hihintayin sa bawat putol. Dahil dito, hindi ito magagamit na pampatagal.

Layo sa server ang isa sa pinakamalaking sanhi ng lag. Nasa Singapore ang server para malapit ito sa mga manlalaro sa Pilipinas. Nasa 70 hanggang 90 ms ang normal na ping doon mula sa Pilipinas.

Kung mas mataas ang ping mo o paputol-putol ang laro:

1. Lumapit sa router, o gumamit ng LAN cable. Kung naka-mobile data, lumipat sa lugar na mas malakas ang signal.
2. Isara ang mga download, video at VPN.
3. Kung mabagal din ang mismong galaw ng screen, ang device ang nahihirapan. Piliin ang **Low** sa **Settings > Graphics**, at isara ang ibang tab.

## Ilagay online

May tatlong bahagi ang laro, at may libreng plan ang lahat:

- **Page**, sa Vercel. Ito ang binubuksan ng mga manlalaro.
- **Game server**, sa Render. Ito ang nagpapares sa mga manlalaro at nagpapasya sa lahat ng nangyayari sa match. Dito rin tumatakbo ang mga bot.
- **Database**, sa Upstash. Dito naka-save ang leaderboard ng lahat, dahil nabubura ang laman ng libreng server tuwing natutulog o nagre-restart ito.

Hindi bagay sa Vercel ang game server. Pinuputol ng libreng plan nito ang bawat koneksyon pagkalipas ng limang minuto, at puwedeng mapunta sa magkaibang kopya ng server ang mga magkalaban.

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

Bubukas na sa address na iyon ang menu, pero hindi pa puwedeng maglaro. Ituloy ang susunod na tatlong hakbang para magkaroon ng game server.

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

Para makipaglaro sa kaibigan, i-click ang **Create room**, saka ang **Copy invite link**, at ipadala ang link. Sa **Quick match** naman, ipapares ka sa mga taong naghahanap din ng kalaban sa parehong mode.

May sariling address ang bawat deployment sa Vercel. Ang nasa ilalim ng **Domains** lang ang ibigay sa iba. Humihingi ng Vercel login ang ibang address, at hindi rin sila tinatanggap ng game server.

### Kapag may binago ka sa laro

Ulitin lang ang Hakbang 1. Kusang ina-update ng Vercel ang page, at ng Render ang server kapag may nagbago rito. Kapag "There is a newer version of the game" ang lumabas, hintaying matapos ang dalawa, saka i-reload ang page. Hindi hinihintay ng dalawa ang mga test na pinapatakbo ng GitHub, kaya tingnan din ang resulta sa **Actions** ng repository.

### Bilang ng mga bumubukas ng laro

May code na ang laro para sa **Web Analytics** ng Vercel. Kailangan mo lang itong i-on nang isang beses:

1. Sa Vercel, buksan ang project, saka ang **Analytics**, at i-click ang **Enable**.
2. Buksan ang **Deployments**. Sa pinakabagong deployment, i-click ang **⋯** > **Redeploy**.
3. Buksan ang laro sa address na nasa ilalim ng **Domains**. Pagkalipas ng ilang sandali, dapat may bilang na sa **Analytics**.

Makikita roon ang mga bumisita, kung ilang beses binuksan ang laro, at kung saan sila galing. Hanggang 50,000 na bilang bawat buwan ang libreng plan. Hindi ipinapadala sa Vercel ang code ng mga private room, at hindi kasama ang click sa X at Telegram.

### Mga link sa X at Telegram

May button ang main menu para sa X at Telegram mo. Nasa [client/src/links.ts](client/src/links.ts) ang dalawang address. Para palitan ang isa, baguhin ang nasa loob ng mga quote, i-save ang file, at ulitin ang Hakbang 1. Kapag walang laman ang address, hindi lalabas ang button nito.

Invite link ng group ang nasa Telegram. Kapag ni-revoke mo ito, hindi na makakasali ang mga manlalaro hanggang mailagay mo ang bagong link.

### Mga limitasyon ng libreng server

- Natutulog ang server pagkalipas ng 15 minutong walang gumagamit. Mga isang minuto bago ito magising. Sinasabi iyon ng menu, at kusang kumokonekta ang laro. Hindi pa puwedeng maglaro habang naghihintay, kahit laban sa bot.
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
| Walang mahanap na kalaban sa **Quick match** | Dapat pareho ang mode na pinili ninyo. Kung walang ibang online, papasok ang bot pagkalipas ng 10 segundo. Kung mayroon, may alok na bot pagdating ng 15 segundo. |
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
| `server/` | Node.js, Express at Socket.IO: mga room, paghahanap ng kalaban, leaderboard at ang bot |
| `client/` | Three.js at Vite: ang 3D na mundo, camera, tunog at menu |
| `e2e/` | Mga test sa totoong browser |

Nasa `shared/src/rules.ts` ang lahat ng numero ng mga ability at power-up. Nasa [server/.env.example](server/.env.example) ang mga setting ng server, gaya ng database, haba ng match, bilang ng lives, kung kailan papasok ang bot kapag walang ibang online (`BOT_ALONE_SECONDS`), kung kailan ito iaalok (`BOT_OFFER_SECONDS`), kung kailan ito kusang papasok (`BOT_FILL_SECONDS`), tagal ng paanyaya (`INVITE_SECONDS`), tagal ng paghihintay sa rematch (`REMATCH_SECONDS`), at tagal ng paghihintay sa nawalan ng koneksyon. Kopyahin ito bilang `server/.env` para sa sarili mong computer. Sa Render, ilagay ang parehong mga pangalan sa **Environment** ng service.

Basahin din ang [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para sa loob ng laro at ang [docs/TEST_REPORT.md](docs/TEST_REPORT.md) para sa resulta ng mga test.

Ginagawa ng code sa project na ito ang lahat ng graphics, tunog at musika. Ang mga font ay Dela Gothic One at Barlow Semi Condensed, na parehong may SIL Open Font License.

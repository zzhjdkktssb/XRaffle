# Frontend evolution

The project owner has no coding background and redesigns the UI over time with Grok. Each version is kept here.

## v3.2 Optional Grok parser (December 2026)

The one-sentence create page still reads the sentence in the browser when `VITE_PARSER_API_URL` is unset. The chip says Local parser, and the line under the sentence says no request is sent. When that URL is set, the same page shows a Grok parser chip and asks the server. If the server answers, the confirm card says Grok read it. If the server returns an error or does not answer before the page gives up, the card falls back to the local rules and says Grok was unavailable.

Every shot below uses the sentence 抽一台 iPhone 18 Pro，3 个人中奖，下周五晚上 8 点开奖, with the wallet disconnected. The Grok shots talk to a local stand-in for `POST /api/parse-raffle`, not to xAI. That stand-in returns an example estimate of 1200, so the stake is 3600 mUSDC. The local rules use the built-in table: 1199, stake 3597 mUSDC. The HTTP 500 shot and the timeout shot are the same picture: both end on the local-parser card with the unavailable line. While the request is in flight, Continue is disabled and grey. At 1440px and at 390px the page does not scroll sideways, and the Chinese sentence and the English labels sit on separate lines where the column is narrow.

### Desktop

<table>
  <tr>
    <th>Local parser</th>
    <th>Waiting on the server</th>
    <th>Grok parser</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/local-iphone-desktop.png" alt="Desktop confirm card after the iPhone sentence with the parser URL unset: Local parser chip, example estimate 1199, stake 3597 mUSDC, draw Dec 18 20:00"></td>
    <td valign="top"><img src="v3.2/grok-loading-desktop.png" alt="Desktop sentence box while the parser request is in flight: Grok parser chip, grey disabled Continue button, the iPhone sentence still in the box"></td>
    <td valign="top"><img src="v3.2/grok-iphone-desktop.png" alt="Desktop confirm card from the Grok parser: Grok parser chip, example estimate 1200, stake 3600 mUSDC, draw Dec 18 20:00"></td>
  </tr>
</table>

<table>
  <tr>
    <th>Server returned 500</th>
    <th>Server did not answer in time</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/grok-fallback-500-desktop.png" alt="Desktop confirm card after the parser endpoint returned HTTP 500: Local parser chip, the line Grok was unavailable, example estimate 1199, stake 3597 mUSDC"></td>
    <td valign="top"><img src="v3.2/grok-fallback-timeout-desktop.png" alt="Desktop confirm card after the parser endpoint did not answer before the page timed out: same local fallback, estimate 1199, stake 3597 mUSDC"></td>
  </tr>
</table>

### Mobile

The phone shot is 390px wide, after a successful Grok parse.

<table>
  <tr>
    <th>Grok parser</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/grok-iphone-mobile.png" alt="Phone confirm card, 390 pixels wide, Grok parser chip, example estimate 1200, stake 3600 mUSDC, Chinese sentence wrapped inside the card"></td>
  </tr>
</table>

## v3.1 One-sentence create (December 2026)

`/create` opens on a sentence box. A local parser reads Chinese and English in the browser and fills a confirm card: prize, winners, per-winner amount, draw time, and stake. Highlighted words stay linked to those chips. A missing field is marked and blocks publish. Advanced settings stays collapsed and holds every field from the previous create form, including the X post ID the contract stores. USDT or USDC in a sentence maps to the whitelisted stake token already used on this page (mUSDC on Base Sepolia). A physical prize is paid as the staked stablecoin equivalent of an example estimate the organizer confirms. The page does not ship an item and does not present that estimate as a live price. Publish uses the existing approve, then create-and-stake, calls, so the wallet confirms twice. After the contract confirms, the page shows the lifecycle and a post draft to copy. Fill manually still opens the previous form.

These shots are the running create page with the wallet disconnected. The iPhone and USDT cards use sample sentences so the parsed draft is visible without a signature.

### Desktop

<table>
  <tr>
    <th>Empty sentence</th>
    <th>iPhone confirm</th>
    <th>USDT, advanced open</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.1/create-empty-desktop.png" alt="Desktop create page with an empty sentence box, local parser label, and example sentences"></td>
    <td valign="top"><img src="v3.1/create-iphone-desktop.png" alt="Desktop confirm card for an iPhone sentence: 3 winners, example estimate 1199 mUSDC, stake 3597 mUSDC, draw on Dec 20"></td>
    <td valign="top"><img src="v3.1/create-usdt-advanced-desktop.png" alt="Desktop confirm card for 10000 USDT split across 10 winners, advanced settings open with the mUSDC stake token and post ID field"></td>
  </tr>
</table>

### Mobile

<table>
  <tr>
    <th>Empty sentence</th>
    <th>iPhone confirm</th>
    <th>USDT, advanced open</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.1/create-empty-mobile.png" alt="Phone create page with the sentence box, local parser label, and example sentences"></td>
    <td valign="top"><img src="v3.1/create-iphone-mobile.png" alt="Phone confirm card for the iPhone sentence, stake 3597 mUSDC, post ID still needed"></td>
    <td valign="top"><img src="v3.1/create-usdt-advanced-mobile.png" alt="Phone confirm card for the USDT sentence with advanced settings open"></td>
  </tr>
</table>

## v3 Motion-first (December 2026)

Shipped in [pull request #10](https://github.com/zzhjdkktssb/XRaffle/pull/10). The page leads with a short line and an animated story: the prize is locked, Chainlink VRF draws a winner, and the winner claims. Longer sentences from the previous UI stay on the page, inside info popovers, Learn more, collapsible panels, and the footer. Mint (`#6ee7b7`) marks locked and verified states. Primary buttons stay white.

The numbers are read from the contract the app already calls. Raffle count is `nextLotteryId`. Total prizes is the sum of `prizeValue` on the raffles the home page already loads (the latest 50). Collateral is shown as 100% because the protocol locks the full stated prize; the existing sentence still says the organizer locks 100%. These shots are the live Base Sepolia UI for XLottery `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`. Raffles #0 and #1 are both marked distributed at 10 mUSDC, so the strip reads 2 raffles and 20 mUSDC.

### Desktop

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3/live-home-desktop.png" alt="v3 desktop home on Base Sepolia: animated story, 2 raffles, 20 mUSDC total, raffles #1 and #0 marked distributed"></td>
    <td valign="top"><img src="v3/live-create-desktop.png" alt="v3 desktop create form: 100 mUSDC prize, stake token visible, mint switch, white Approve, create, and stake button"></td>
    <td valign="top"><img src="v3/live-detail-raffle-1-desktop.png" alt="v3 desktop detail for Raffle #1, status Marked distributed, 10 mUSDC, winner address and verify rail"></td>
  </tr>
</table>

### Mobile

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3/live-home-mobile.png" alt="v3 phone home: story, 2 raffles, 20 mUSDC, raffles #1 and #0"></td>
    <td valign="top"><img src="v3/live-create-mobile.png" alt="v3 phone create form with the full stake-token address visible"></td>
    <td valign="top"><img src="v3/live-detail-raffle-1-mobile.png" alt="v3 phone detail for Raffle #1, status Marked distributed"></td>
  </tr>
</table>

## v2 Monochrome (December 2026)

Shipped in [pull request #6](https://github.com/zzhjdkktssb/XRaffle/pull/6). Near-black background, gray cards with 1px borders, white primary buttons, and color only on status dots. The typefaces are Geist and Geist Mono.

Desktop shots are from the live Base Sepolia UI. The mobile row is the same monochrome layout.

### Desktop

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v2/live-home-desktop.png" alt="Monochrome desktop home: Raffle #0 is marked distributed, prize 10 mUSDC"></td>
    <td valign="top"><img src="v2/live-create-desktop.png" alt="Monochrome desktop create form: 10 mUSDC prize, 1 winner, stake at creation checked, white primary button"></td>
    <td valign="top"><img src="v2/live-detail-raffle-0-desktop.png" alt="Monochrome desktop detail for Raffle #0, status Marked distributed"></td>
  </tr>
</table>

### Mobile

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v2/after-home-mobile.png" alt="Monochrome phone home: Raffle #0 is staked, prize 10 mUSDC, white Create raffle button"></td>
    <td valign="top"><img src="v2/after-create-mobile.png" alt="Monochrome phone create form with a white Connect wallet button"></td>
    <td valign="top"><img src="v2/after-detail-mobile.png" alt="Monochrome phone detail for Raffle #0, status Staked, 10 mUSDC locked"></td>
  </tr>
</table>

## v1 Original prototype (before December 2026)

The first testnet UI, with orange accents.

### Desktop

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v1/before-home-desktop.png" alt="Original desktop home: cream page, orange buttons, Raffle #0 staked for 10 mUSDC"></td>
    <td valign="top"><img src="v1/before-create-desktop.png" alt="Original desktop create form with an orange Approve, create, and stake button"></td>
    <td valign="top"><img src="v1/before-detail-desktop.png" alt="Original desktop detail for Raffle #0, orange header, status Staked"></td>
  </tr>
</table>

### Mobile

<table>
  <tr>
    <th>Home</th>
    <th>Create</th>
    <th>Detail</th>
  </tr>
  <tr>
    <td valign="top"><img src="v1/before-home-mobile.png" alt="Original phone home: orange Connect wallet button, Raffle #0 staked for 10 mUSDC"></td>
    <td valign="top"><img src="v1/before-create-mobile.png" alt="Original phone create form with an orange Connect wallet button"></td>
    <td valign="top"><img src="v1/before-detail-mobile.png" alt="Original phone detail for Raffle #0, status Staked, orange accents"></td>
  </tr>
</table>

New versions are added at the top.

# Frontend evolution

The project owner has no coding background and redesigns the UI over time with Grok. Each version is kept here.

## v3.2 Optional Grok parser (December 2026)

The create page opens on one English sentence and one primary button, Stake & create. The example in the box and on the Try row is “Giveaway an iPhone 18 Pro, 3 winners, draw next Friday 8pm”. Chinese sentences still parse. They stay in the source and are not shown as the default.

With the parser URL unset, the chip says Local parser. The built-in table prices an iPhone 18 Pro at 1199, so three winners stake 3597 mUSDC, and next Friday 8pm is Dec 11, 2026 at 20:00. With the URL set, the same sentence is sent to the server. The shots below use a local stand-in, not xAI. That stand-in returns an example estimate of 1200, so the stake is 3600 mUSDC and the chip says Grok parser. If the server fails, the page still falls back to the local rules.

Highlighted words are light text on a mint wash, including after the highlight animation finishes. A comma, or the Chinese comma, sits against the highlight. “next Friday” and “8pm” keep the single space that is in the sentence. Each number sits in an 18 by 18 mint circle. The digit’s ink is centered in that circle on desktop and at 390px. On an English draft the estimate line reads “example estimate — confirm before staking.” The Chinese label stays in the source and is shown when the sentence itself is Chinese.

The X post field sits above the button. A full x.com or twitter.com status link is reduced to the numeric id the contract stores. The estimate stays editable and is labeled as an example to confirm. Fill manually and Advanced settings stay available and start collapsed. The contract calls are unchanged: approve the stake token for the lottery, then createAndStake (or createLottery if the collapsed option to stake later is on). When the wallet can batch both calls, one confirmation covers them. Otherwise the same click approves, then creates, and skips the approval when the allowance is already enough. The step shots use a development-only preview so the page can show those states without a wallet. A production build ignores that preview.

At 1440px and at 390px the page does not scroll sideways.

### Desktop

<table>
  <tr>
    <th>Empty sentence</th>
    <th>Local parser</th>
    <th>Grok parser</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/local-prompt-desktop.png" alt="Desktop create page with the English example sentence, local parser chip, and Continue"></td>
    <td valign="top"><img src="v3.2/local-english-desktop.png" alt="Desktop confirm card, local parser, estimate 1199, stake 3597 mUSDC, draw Dec 11 20:00, Stake and create"></td>
    <td valign="top"><img src="v3.2/grok-english-desktop.png" alt="Desktop confirm card, Grok parser, estimate 1200, stake 3600 mUSDC, draw Dec 11 20:00, Stake and create"></td>
  </tr>
</table>

### Badges

Zoomed sentence highlights and field cards. Desktop is 1440px. The phone crops are 390px wide.

<table>
  <tr>
    <th>Sentence, desktop</th>
    <th>Sentence, 390px</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/badge-sentence-desktop.png" alt="Zoomed English sentence. Commas sit against the highlights, and next Friday and 8pm keep one space."></td>
    <td valign="top"><img src="v3.2/badge-sentence-mobile.png" alt="Zoomed English sentence at 390px. Commas sit against the highlights."></td>
  </tr>
</table>

The estimate area on an English draft. The value is still editable.

<img src="v3.2/estimate-english.png" alt="Estimate card reading example estimate, confirm before staking, with the value 1199 mUSDC">

<table>
  <tr>
    <th>Field cards, desktop</th>
    <th>Field cards, 390px</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/badge-fields-desktop.png" alt="Zoomed prize, winners, per winner, draw time, and stake cards with centered mint numbers"></td>
    <td valign="top"><img src="v3.2/badge-fields-mobile.png" alt="Zoomed field cards at 390px with centered mint numbers"></td>
  </tr>
</table>

### One button

Idle is the live page with a post id filled in. The 1/2, 2/2, batch, and success shots are the development preview of that same card.

<table>
  <tr>
    <th>Idle</th>
    <th>1/2 Approve</th>
    <th>2/2 Create and stake</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/stake-idle.png" alt="Stake summary with a white Stake and create button and the extracted post id"></td>
    <td valign="top"><img src="v3.2/stake-step1.png" alt="Same card on step 1 of 2, approving the stake token, button grey"></td>
    <td valign="top"><img src="v3.2/stake-step2.png" alt="Same card on step 2 of 2, creating and staking"></td>
  </tr>
</table>

<table>
  <tr>
    <th>Batched confirmation</th>
    <th>Published and staked</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/stake-batch.png" alt="Same card while the wallet confirms the batched approve and create"></td>
    <td valign="top"><img src="v3.2/stake-success.png" alt="Published and staked page with the post draft and the staked lifecycle step"></td>
  </tr>
</table>

### Mobile

Both phone shots are 390px wide, after the English sentence, with the post id filled in.

<table>
  <tr>
    <th>Local parser</th>
    <th>Grok parser</th>
  </tr>
  <tr>
    <td valign="top"><img src="v3.2/local-english-mobile.png" alt="Phone confirm page, local parser, estimate 1199, stake 3597 mUSDC"></td>
    <td valign="top"><img src="v3.2/grok-english-mobile.png" alt="Phone confirm page, Grok parser, estimate 1200, stake 3600 mUSDC"></td>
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

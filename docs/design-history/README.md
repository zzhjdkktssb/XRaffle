# Frontend evolution

The project owner has no coding background and redesigns the UI over time with Grok. Each version is kept here.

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

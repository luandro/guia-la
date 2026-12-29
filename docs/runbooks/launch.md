# Putting cotiju.app online

Only the owner runs these commands: they change the owner's Cloudflare account (approval list items 1, 6 and 11). Each command says what it will change and does nothing until you type `yes`. Everything stays on Cloudflare's free plan.

## Before the first time

You need Node 24 and pnpm (see the [README](../../README.md)) and a clone of `main`:

    pnpm install --frozen-lockfile
    pnpm launch:login

The second command opens Cloudflare's sign-in in your browser.

## 1. The test site

    pnpm launch:test

It creates two empty databases, `guia-la-test` and `guia-la-live`, fills the first with made-up places, boats and moto-taxis, puts the test site online and checks it. It ends with the address, which looks like `https://guia-la-test.<your name>.workers.dev`. Search engines are told not to list it, but anyone with the address can open it.

Run it again any time. It replaces the test site with the version in your clone.

Open the address on your phone. Then look at **Workers & Pages > guia-la-test > Metrics** in Cloudflare: the free plan allows 10 ms of CPU time per request, and errors named "exceeded CPU" mean that it isn't enough.

## 2. The content file

The live site takes one JSON file with everything a visitor reads. Keep it outside git, for example in `tools/launch/content/launch.json`, which git ignores. It is also the record of where each entry came from and who agreed to it, so keep a backup.

```json
{
  "destination": "cotijuba",
  "contact": {
    "name": "Associação de exemplo",
    "email": "guia@example.org"
  },
  "places": [
    {
      "slug": "praia-de-exemplo",
      "category": "beach",
      "location": { "lat": -1.24, "lng": -48.55 },
      "content": {
        "pt-BR": {
          "name": "Praia de exemplo",
          "summary": "Uma frase sobre o lugar.",
          "machineTranslated": false
        }
      },
      "offers": ["food", "drinks", "toilets", "shade", "pix"],
      "howToGetThere": {
        "pt-BR": "Caminhada a partir do trapiche."
      },
      "tips": {
        "pt-BR": "Leve água e protetor solar."
      },
      "photos": [
        {
          "file": "praia-de-exemplo.jpg",
          "width": 1600,
          "height": 1200,
          "alt": { "pt-BR": "O que a foto mostra" },
          "credit": "Quem tirou a foto",
          "license": "Direitos reservados",
          "checkedAt": "2026-12-20",
          "permissionOn": "2026-12-19"
        }
      ],
      "source": "Associação de exemplo",
      "sourceUrl": "https://example.org/praias",
      "checkedAt": "2026-12-20",
      "license": "Direitos reservados"
    }
  ],
  "boats": [],
  "services": []
}
```

- `contact` is who answers for the site and gets the mistakes visitors report. The name and address are public, on the privacy page and in the report link of each place. The live site needs one.
- `category` is `beach`, `restaurant`, `stay`, `waterfall`, `trail`, `culture`, `attraction` or `service`. A `service` place is a fixed public or visitor point (such as a health post or the pier), separate from `services` below, which lists individual moto-taxi drivers (D-31).
- `content` needs `pt-BR`. A missing language shows the Portuguese text with a label.
- `offers`, `howToGetThere` and `tips` are optional. Leave out any field you have not checked; the site hides empty sections.
  - `offers` takes unique ids from this fixed list: `food`, `drinks`, `toilets`, `shower`, `shade`, `parking`, `stay`, `wheelchair`, `card`, `pix`. Each id has its name in all six languages.
  - `howToGetThere` and `tips` hold text per language. When either field is used, it needs `pt-BR`; a missing language falls back to Portuguese with the "showing original" label.
- Visitors see `source`, `license`, `checkedAt` and each photo's `credit`. They don't see `permissionOn`, the day the photo's author agreed in writing.
- Photos go in a folder named `photos` beside the file, at most two for each place. The command refuses a photo that still holds camera data, because that can say where it was taken, and one heavier than 500 KB, because visitors open it on a weak signal.
- `services` holds the moto-taxi drivers, one entry each. They are people, not stands (D-31), so an entry has no position. It needs `slug`, `name`, `vehicle` (`moto` or `motorrete`), `phone` and `consent`: `consentedAt` (the day of the yes), `recordedBy` (a role, not a name) and `scope`. `whatsapp`, `hours`, `area`, `priceFrom` (in reais) and `payments` (`cash`, `pix`, `card`) are for what the driver told you; leave out the rest. The consent stays in your file: it never goes to the site or its database. If a driver wants to leave, remove the whole entry and launch the live site again, and the test site too if it ever held the entry. Don't use `launch:back` after that, because an earlier version would bring them back.
- `boats` and `services` can stay empty. Their fields are in `packages/contracts/src/checked-content.ts`, and the command names any field that is wrong.

Before you add someone's text or photo, get their permission in writing (D-11). They can send this message, with the parts in brackets filled in:

> Autorizo o guía.la a publicar [o texto / as fotos] que fiz de [lugar] no site, nos aplicativos e na cópia salva no celular do visitante, com o crédito "[nome]". O guía.la pode ajustar o tamanho, corrigir e traduzir. Os direitos continuam sendo meus, e posso pedir a retirada quando quiser.

Keep the message with the content file. If they take the permission back, remove the item and launch the live site again, and the test site too if it ever held the item.

Before you add a driver, ask them (D-31), for example: "Posso colocar seu nome e telefone no guia cotiju.app?" A simple yes is enough, spoken or by message. Note the day in the content file. If a driver wants to leave, remove the entry and launch the live site again, and the test site too if it ever held the entry.

`Direitos reservados` tells visitors that nobody else may reuse the content. An entry from another source shows that source's own terms instead.

Tides aren't in the file. Every launch loads the Brazilian Navy's printed table for Ilha do Mosqueiro (`tools/launch/tides/`), the nearest place that has one, and the site credits it. It covers 2027 only: from January 1, 2028 the site says that tides are out of date, until someone adds the next year's table, as [the notes beside it](../../tools/launch/tides/README.md) say.

Look at the site with your content on your own computer first, at `http://127.0.0.1:8788`:

    pnpm launch:local --content tools/launch/content/launch.json

`pnpm launch:test --content <file>` puts the same on the test site, where anyone with the address can read it.

## 3. The live site

    pnpm launch:live --content tools/launch/content/launch.json

It ends with an address like `https://guia-la-live.<your name>.workers.dev`. It refuses made-up content and a clone with uncommitted changes. To change a place or add a photo, edit the file and run the command again.

Read `/pt-BR/privacy` there before you connect the domain. It is your promise to visitors: what the site collects, who delivers it, and that reports are answered and deleted within 6 months. Its words are in the six files under `apps/app/src/i18n/locales/`.

## 4. cotiju.app

This is the step visitors notice: the old site stops showing. Do it after you have tried the live site at its `workers.dev` address.

First, in Cloudflare:

1. Check that `cotiju.app` is listed under your account's domains. The command can only connect a domain that Cloudflare manages.
2. Open its **DNS > Records** and write down every record, or export them. You need them to bring back the old site. Leave the `MX` and `TXT` records alone, because email can depend on them.

Then run the live command again with the domain:

    pnpm launch:live --content tools/launch/content/launch.json --domain cotiju.app

It replaces the DNS record of `cotiju.app` itself. Keep `--domain cotiju.app` in every later run.

Old links keep working: each address of the old app leads to the closest page (`tools/launch/old-app.ts`). A phone that still opens the old app from its saved copy finds the new site's `/sw.js`, which clears that copy, reloads, and saves the new guide.

**To bring back the old site:** in **Workers & Pages > guia-la-live > Settings > Domains & Routes**, remove `cotiju.app`. Then put its DNS record back as you wrote it down. Phones that visited the new site ask the network first, so with a normal signal they show the old one again. On a very weak signal they can still show the saved guide, until the old app's own `/sw.js` reaches them and takes its place.

**Don't publish the old app over it.** In `luandro/cotiju-app`, a push to `main` still sends the old app to `cotiju.app` on Surge (`.github/workflows/deploy-surge.yml`). Once the domain points at Cloudflare that no longer reaches visitors, but turn the workflow off to keep it clear.

## 5. A warning when the site is down

GitHub can check the site twice an hour and email you when it fails. It costs nothing, because this repository is public. Agents can't add workflow files here, so once `cotiju.app` shows the new site, add it yourself from a clone of `main`:

    git switch -c site-check
    cp tools/site-check/site-check.yml .github/workflows/
    git add .github/workflows/site-check.yml
    git commit -m "Check that cotiju.app is up"
    git push -u origin site-check

Open a pull request from that branch and merge it. Then start it once by hand, under **Actions > Site check > Run workflow**, and see that it passes.

- Each check opens the list of places, one place and the API. It fails when one of them still fails after three tries in a minute. The email names your workflow, and its log says what is wrong.
- GitHub emails the person who last changed the schedule in that file, so merge it with your own account. In your GitHub **Settings > Notifications**, under **Actions**, email has to be on. A lasting outage sends an email for each check.
- GitHub can run a check late or skip one when it is busy, and it turns the schedule off after 60 days without any change in the repository. It then has to be turned on again under **Actions**.

You can run the same check any time:

    node tools/site-check/site-check.mjs https://cotiju.app

## Going back

    pnpm launch:back test
    pnpm launch:back live

It brings back the version that was online before, with the places, boats and moto-taxi drivers that it had. The database keeps the added columns so either version can read it while the site switches back. To go forward again, launch again. Cloudflare keeps the earlier data for 7 days on the free plan. After that, the command says that the data didn't go back and asks whether to bring back only the version; launch again with the content file you want. If going back stops for any other reason, run the same command again: it carries on from where it stopped.

**After someone took a permission back, don't use `launch:back` on either site:** the version before that update still holds their name, text, photo or phone number, and going back puts it online again. Fix the problem and launch again with the current content file instead.

## If something fails

| What you see | What to do |
|---|---|
| "You're not signed in to Cloudflare" | `pnpm launch:login` |
| "more than one Cloudflare account" | Run the line it prints for the right account in front of the command |
| "is online, but:" and a list | The site is up with those problems. `pnpm launch:back` brings back the version before, unless that one holds something withdrawn (see "Going back") |
| "doesn't show version … yet" | Wait a minute and open the address. If it still shows the old version, run the command again |
| "The new version didn't go online" | The site is as it was. Read the error under it, then run the command again |
| "Editors have worked in the database" | The content file no longer holds everything, so the command loads nothing |

## Rehearsed without an account

`tools/launch/cloudflare.test.ts` runs the same commands with the real Wrangler against a stand-in for Cloudflare. `tools/launch/launch.test.ts` runs the site and the API together under `wrangler dev`. Neither shows that Cloudflare itself accepts them: the first `pnpm launch:test` does.

# Published tide tables

`ilha-do-mosqueiro-2027.json` copies the table for Ilha do Mosqueiro (Pará), 2027, from [Tábuas de Maré 2027](https://www.marinha.mil.br/chm/tabuas-de-mare-2027) of the Brazilian Navy's Centro de Hidrografia da Marinha (64th edition, pages 28 to 30). Its site publishes under [CC BY-ND 3.0](https://creativecommons.org/licenses/by-nd/3.0/deed.pt_BR): credit the Navy and change nothing. What its terms leave open, and who decided to publish, is in [the source review](../../../docs/spikes/08-upstream-providers.md#update-2026-12-26-the-navys-table). This folder is not under the repository's own license.

Each line is one printed day, time then height in metres, in local time (UTC-3).

- **Checked on 2026-12-26:** all 1409 tides were read twice from the PDF, once by eye and once by comparing each printed digit with the average picture of that digit. The two reads agree on all of them. `tide-table.test.ts` loads the file and compares what the API answers for each of the 365 days with these lines.
- **One low is missing in the original,** between 17:49 on March 31 and 06:40 on April 1. It stays missing here.
- **Mosqueiro is not Cotijuba.** Against a 2026 table for Cotijuba, 53 tides from January and July differ like this: high tide from 14 minutes earlier to 38 later, low tide from 69 minutes earlier to 18 later. The site says so in words.

## The next year

1. Copy the new table into a file like this one, and check it a second time.
2. Add its `source`, address and license to `packages/contracts/src/tide-tables.ts`.
3. Load it in `tools/launch/tide-table.ts`, beside the current one until the year ends, then launch again.

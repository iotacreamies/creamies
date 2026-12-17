// Builds summary.json from all epoch files: a small overview for the Cream Validator page
// (cream.ovh/validator), which cannot load hundreds of epoch files. The validator's own
// address is left out, like in the payback itself. Run after the payback: npm run summary
import { readdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import { getFullnodeUrl, IotaClient } from "@iota/iota-sdk/client";
import { network, validatorAddress } from "./const.js";
import type { EpochData } from "./types.js";

const EPOCH_DIR = "./epoch";

/** [epoch, stake (nanos), APY %] of the validator's staking pool for every epoch on chain, from its
 *  exchange rate per epoch. APY like the RPC's getValidatorsApy: daily growth × 365.
 *  Empty when the chain cannot be read: the payback overview is written anyway. */
async function validatorHistory(): Promise<[number, number, number][]> {
  try {
    const iota = new IotaClient({ url: getFullnodeUrl(network) });
    const state = await iota.getLatestIotaSystemState();
    const v = state.activeValidators.find((x) => x.iotaAddress === validatorAddress);
    if (!v) return [];
    const fields: [number, string][] = [];
    let cursor: string | null | undefined = null;
    do {
      const page: Awaited<ReturnType<IotaClient["getDynamicFields"]>> = await iota.getDynamicFields({ parentId: v.exchangeRatesId, cursor });
      for (const d of page.data) fields.push([Number(d.name.value), d.objectId]);
      cursor = page.hasNextPage ? page.nextCursor : null;
    } while (cursor);
    fields.sort((a, b) => a[0] - b[0]);
    const wanted = fields;
    const rates: { epoch: number; iota: number; rate: number }[] = [];
    for (let i = 0; i < wanted.length; i += 50) {
      const batch = wanted.slice(i, i + 50);
      const objs = await iota.multiGetObjects({ ids: batch.map((f) => f[1]), options: { showContent: true } });
      objs.forEach((o, j) => {
        const f = (o.data?.content as any)?.fields?.value?.fields;
        if (!f) return;
        const iotaAmount = Number(f.iota_amount);
        rates.push({ epoch: batch[j]![0], iota: iotaAmount, rate: iotaAmount / Number(f.pool_token_amount) });
      });
    }
    const out: [number, number, number][] = [];
    for (let i = 1; i < rates.length; i++) {
      const prev = rates[i - 1]!;
      const cur = rates[i]!;
      if (cur.epoch !== prev.epoch + 1) continue;
      const apy = Math.round((cur.rate / prev.rate - 1) * 365 * 10000) / 100;
      if (Number.isFinite(apy)) out.push([cur.epoch, cur.iota, apy]); // not at the pool's very first epoch
    }
    return out;
  } catch (e) {
    console.warn("Validator history not available:", e);
    return [];
  }
}

type Holder = {
  address: string;
  /** paid back in total, nanos */
  total: number;
  /** epochs with a payback */
  epochs: number;
  firstEpoch: number;
  lastEpoch: number;
  /** staked amount in the latest epoch with a payback, nanos */
  stake: number;
};

async function run() {
  const epochs = (await readdir(EPOCH_DIR))
    .filter((f) => /^\d+\.json$/.test(f))
    .map((f) => parseInt(f))
    .sort((a, b) => a - b);

  const holders = new Map<string, Holder>();
  // [epoch, commission %, paid back (nanos), holders]
  const perEpoch: [number, number, number, number][] = [];

  for (const epoch of epochs) {
    const data = JSON.parse(
      await readFile(join(EPOCH_DIR, `${epoch}.json`), "utf8"),
    ) as EpochData;
    const stakeOf = new Map<string, number>();
    let paid = 0;
    for (const entry of data.paybackData) {
      const { address, value } = entry.delegation;
      if (address === validatorAddress || !entry.didReceivePayback) continue;
      const amount = Math.floor(entry.commission);
      paid += amount;
      stakeOf.set(address, (stakeOf.get(address) ?? 0) + value);
      const h = holders.get(address) ?? {
        address,
        total: 0,
        epochs: 0,
        firstEpoch: epoch,
        lastEpoch: epoch,
        stake: 0,
      };
      h.total += amount;
      holders.set(address, h);
    }
    for (const [address, stake] of stakeOf) {
      const h = holders.get(address)!;
      h.epochs++;
      h.lastEpoch = epoch;
      h.stake = stake;
    }
    perEpoch.push([epoch, data.epochCommission, paid, stakeOf.size]);
  }

  const all = [...holders.values()].sort((a, b) => b.total - a.total);
  // Addresses whose owners objected to being listed (privacy policy): left out of the
  // holder list only; totals and the holder count still include them.
  const hidden = new Set<string>(
    await readFile("hidden.json", "utf8")
      .then((t) => (JSON.parse(t) as string[]).map((a) => a.toLowerCase()))
      .catch(() => []),
  );
  const summary = {
    updated: new Date().toISOString(),
    firstEpoch: epochs[0] ?? null,
    lastEpoch: epochs[epochs.length - 1] ?? null,
    totalPaid: all.reduce((s, h) => s + h.total, 0),
    holderCount: all.length,
    holders: all.filter((h) => !hidden.has(h.address.toLowerCase())),
    epochs: perEpoch,
    /** [epoch, stake (nanos), APY %] */
    validator: await validatorHistory(),
  };
  await writeFile("summary.json", JSON.stringify(summary), "utf8");
  console.log(
    `Saved summary.json: ${all.length} holders (${hidden.size} hidden), ${(summary.totalPaid / 1e9).toFixed(2)} IOTA over ${epochs.length} epochs, ${summary.validator.length} epochs of validator history`,
  );
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

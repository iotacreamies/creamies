import {
  calculateRewardsAndCommission,
  executePayback,
  getAllDelegations,
  getDataFromSystemState,
  getHistoricCommission,
  getNFTCollectionOwners,
} from "./util.js";
import { mkdir, readdir, readFile, writeFile } from "fs/promises";
import { join } from "path";
import type { EpochData } from "./types.js";
import { validatorAddress } from "./const.js";

const EPOCH_DIR = "./epoch";

async function readEpochFile(epoch: number): Promise<EpochData | null> {
  try {
    const content = await readFile(join(EPOCH_DIR, `${epoch}.json`), "utf8");
    return JSON.parse(content) as EpochData;
  } catch {
    return null;
  }
}

async function writeEpochFile(epoch: number, data: EpochData): Promise<void> {
  await mkdir(EPOCH_DIR, { recursive: true });
  await writeFile(
    join(EPOCH_DIR, `${epoch}.json`),
    JSON.stringify(data, null, 2),
    "utf8",
  );
  console.log(`Saved epoch/${epoch}.json`);
}

async function getLatestSavedEpoch(): Promise<number> {
  const epochs = (await readdir(EPOCH_DIR))
    .filter((f) => /^\d+\.json$/.test(f))
    .map((f) => parseInt(f));
  if (epochs.length === 0) {
    throw new Error("No epoch files found");
  }
  return Math.max(...epochs);
}

async function run() {
  try {
    const { currentEpoch, validator } = await getDataFromSystemState();
    if (!validator) {
      throw new Error("Couldn't find validator");
    }
    console.log(`Current epoch: ${currentEpoch}`);
    console.log(`Validator: ${validator.name}`);

    const epochData = await readEpochFile(currentEpoch);
    if (epochData) {
      console.error(
        "Data for current epoch already exists. Running payback mechanism now",
      );
      await executePayback(EPOCH_DIR);
      console.log("SUCCESS");
      return;
    }

    console.log("NEW EPOCH FOUND! Running data retrieval mechanism now");

    const latestSavedEpoch = await getLatestSavedEpoch();

    const delegations = await getAllDelegations();
    console.log(`Number of delegations: ${delegations.length}`);

    const owners = await getNFTCollectionOwners();
    console.log(`Found ${owners.length} unique owners of NFT collection`);

    // Also covers epochs that were missed because no run happened during them.
    // For those, today's delegations and NFT owners are the best available data.
    for (let epoch = latestSavedEpoch + 1; epoch <= currentEpoch; epoch++) {
      const missed = epoch < currentEpoch;
      if (missed) {
        console.warn(`Catching up on missed epoch ${epoch}`);
      }

      const previousEpochCommission = (await readEpochFile(epoch - 1))
        ?.epochCommission;
      if (!previousEpochCommission) {
        throw new Error(`Missing commission of epoch ${epoch - 1}`);
      }

      const newEpochData: EpochData = {
        epochCommission: missed
          ? await getHistoricCommission(epoch)
          : Math.max(
              parseFloat(validator.votingPower) / 100,
              parseFloat(validator.commissionRate) / 100,
            ),
        paybackData: [],
      };

      const eligibleDelegations = delegations.filter(
        (d) => d.activationEpoch < epoch - 1,
      );
      console.log(
        `Delegations with rewards in epoch ${epoch - 1}: ${eligibleDelegations.length}`,
      );

      // The validator's own stake never gets a payback, even if it holds a Creamie
      const delegationsWithNFTs = eligibleDelegations.filter(
        (delegation) =>
          delegation.address !== validatorAddress &&
          owners.some((owner) => owner === delegation.address),
      );
      console.log(
        `${delegationsWithNFTs.length} of ${eligibleDelegations.length} delegators own one or more of the desired NFTs and are therefore eligible for commission payback`,
      );

      await calculateRewardsAndCommission(
        validator,
        epoch,
        delegationsWithNFTs,
        newEpochData,
        previousEpochCommission,
      );

      await writeEpochFile(epoch, newEpochData);
    }

    console.log("Running payback mechanism now");
    await executePayback(EPOCH_DIR);

    console.log("SUCCESS");
  } catch (error) {
    console.error("Error executing script:", error);
    // Let the workflow show a failed run instead of a green one
    process.exitCode = 1;
  }
}

run();

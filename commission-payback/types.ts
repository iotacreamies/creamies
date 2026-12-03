export type EpochData = { epochCommission: number; paybackData: PaybackEntry[] };

export type PaybackEntry = {
  delegation: Delegation;
  reward: number;
  formattedReward: string;
  commission: number;
  formattedCommission: string;
  didReceivePayback: boolean;
};

export type Delegation = {
  address: string;
  activationEpoch: number;
  value: number;
  formattedValue: string;
};

export type ValidatorEpochInfo = {
  epoch: string;
  validator_address: string;
  voting_power: string;
  commission_rate: string;
};

export type Creamies = {
  address: string;
  owner: string;
};

export type GraphQLReturnStakes = {
  data: {
    objects: {
      pageInfo: {
        hasNextPage: boolean;
        endCursor: string;
      };
      nodes: [
        {
          address: string;
          owner?: {
            owner: {
              address: string;
            };
          };
          asMoveObject: {
            contents: {
              json: {
                id: string;
                pool_id: string;
                stake_activation_epoch: string;
                principal: {
                  value: string;
                };
              };
            };
          };
        },
      ];
    };
  };
};

export type GraphQLReturnCreamies = {
  data: {
    objects: {
      pageInfo: {
        hasNextPage: boolean;
        endCursor: string;
      };
      nodes: [
        {
          address: string;
          owner?: {
            owner: {
              address: string;
            };
          };
        },
      ];
    };
  };
};

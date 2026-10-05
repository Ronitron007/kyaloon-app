// Node 06: the only import path for the shared agent contracts in the app.
// src/agent/contracts/ is a byte-identical mirror of kyaloonAI src/contracts/. Never edit it.
// To update it, run kyaloonAI `pnpm contracts:sync -- --source-ref <release sha> --app <this repo> --write`.
export * from './contracts/agent-contracts'

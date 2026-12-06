import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { aevumFork, aevumRpcUrl, aevumTestnet, forkRpcUrl } from "./chains";

export const wagmiConfig = createConfig({
  chains: [aevumTestnet, aevumFork],
  multiInjectedProviderDiscovery: true,
  connectors: [injected({ shimDisconnect: true })],
  transports: {
    [aevumTestnet.id]: http(aevumRpcUrl, { retryCount: 4, retryDelay: 350 }),
    [aevumFork.id]: http(forkRpcUrl, { retryCount: 2, retryDelay: 200 }),
  },
  ssr: true,
});

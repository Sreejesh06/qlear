# Qlear — Programmable SLA Clearing & Hybrid Post-Quantum Treasury on QDay Aevum
SHELL := /bin/bash
.DEFAULT_GOAL := help

AEVUM_RPC     ?= https://rpc-test.qday.info
EXPLORER_API  ?= https://explorer-test.qday.info/api/
LOCAL_RPC     ?= http://127.0.0.1:8545
FORK_PORT     ?= 8555
FORK_RPC      ?= http://127.0.0.1:$(FORK_PORT)
FORK_CHAIN    := 440050
TUSD8         := 0x456569838f1d43009A91ebA4263147Afd7233483
TUSD8_MM      := 0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1
ANVIL_0       := 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
AMOUNT        ?= 100

.PHONY: help install build test test-fork check anvil fork deploy-local deploy-fork deploy-aevum verify-aevum deal dev

help: ## List available make targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36mmake %-14s\033[0m %s\n", $$1, $$2}'

install: ## Install Solidity submodules and pnpm workspace packages
	git submodule update --init --recursive
	pnpm install

build: ## Compile Solidity contracts (Shanghai EVM) and verify zero Cancun opcodes
	cd contracts && forge build
	node tools/check-shanghai.mjs contracts/out

test: ## Run Foundry unit, fuzz (>=1,000 runs), negative-control, and invariant tests
	cd contracts && forge test --no-match-path 'test/fork/*' -vv

test-fork: ## Run Foundry live fork tests against Aevum Testnet (Chain 44005)
	cd contracts && forge test --match-path 'test/fork/*' --fork-url $(AEVUM_RPC) --evm-version shanghai -vv

check: build test test-fork ## Full contract + TypeScript verification suite
	pnpm -r typecheck
	pnpm test

anvil: ## Start empty local Shanghai chain (31337)
	anvil --hardfork shanghai

fork: ## Start local Shanghai fork of Aevum Testnet on 127.0.0.1:8555 (Chain 440050)
	anvil --fork-url $(AEVUM_RPC) --hardfork shanghai --chain-id $(FORK_CHAIN) --port $(FORK_PORT)

deploy-local: ## Deploy Qlear suite + MockUSD8 to local anvil (31337)
	cd contracts && forge script script/Deploy.s.sol --rpc-url $(LOCAL_RPC) --broadcast --legacy --unlocked --sender $(ANVIL_0)

deploy-fork: ## Deploy Qlear suite (using live tUSD8 & ML-DSA-65 verifier) to local Aevum fork (440050)
	@test "$$(cast chain-id --rpc-url $(FORK_RPC))" = "$(FORK_CHAIN)" || (echo "Start 'make fork' on port $(FORK_PORT) first." && exit 1)
	@DEPLOYER=$$(cast to-check-sum-address 0x$$(openssl rand -hex 20)); \
	  cast rpc anvil_setBalance $$DEPLOYER 0x8ac7230489e80000 --rpc-url $(FORK_RPC) > /dev/null && \
	  cast rpc anvil_impersonateAccount $$DEPLOYER --rpc-url $(FORK_RPC) > /dev/null && \
	  echo "Deploying Qlear from ephemeral fork address $$DEPLOYER" && \
	  cd contracts && TREASURY_OWNER=$${TREASURY_OWNER:-$(ANVIL_0)} forge script script/Deploy.s.sol --rpc-url $(FORK_RPC) --broadcast --legacy --unlocked --sender $$DEPLOYER

deploy-aevum: ## Deploy Qlear suite to Aevum Testnet (Chain 44005) via Foundry keystore ACCOUNT=<name>
	@test -n "$(ACCOUNT)" || (echo "Set ACCOUNT=<name> (created via 'cast wallet import <name> --interactive')." && exit 1)
	cd contracts && forge script script/Deploy.s.sol --rpc-url $(AEVUM_RPC) --broadcast --legacy --account $(ACCOUNT)

verify-aevum: ## Verify a deployed contract on QDay Blockscout (CONTRACT=<addr> TARGET=src/File.sol:Name [ARGS=0x...])
	@test -n "$(CONTRACT)" -a -n "$(TARGET)" || (echo "Usage: make verify-aevum CONTRACT=0x... TARGET=src/QlearSLANote.sol:QlearSLANote [ARGS=0x...]" && exit 1)
	cd contracts && forge verify-contract --chain-id 44005 --evm-version shanghai --num-of-optimizations 200 \
	  --verifier blockscout --verifier-url $(EXPLORER_API) \
	  $(if $(ARGS),--constructor-args $(ARGS),) $(CONTRACT) $(TARGET)

deal: ## Mint AMOUNT tUSD8 and 10 tQDAY on local Aevum fork (440050) to TO=0x...
	@test -n "$(TO)" || (echo "Usage: make deal TO=0x... [AMOUNT=100]" && exit 1)
	@test "$$(cast chain-id --rpc-url $(FORK_RPC))" = "$(FORK_CHAIN)" || (echo "This target only runs against 'make fork'." && exit 1)
	@cast rpc anvil_setBalance $(TO) 0x8ac7230489e80000 --rpc-url $(FORK_RPC) > /dev/null
	@cast rpc anvil_impersonateAccount $(TUSD8_MM) --rpc-url $(FORK_RPC) > /dev/null
	@cast rpc anvil_setBalance $(TUSD8_MM) 0x56BC75E2D63100000 --rpc-url $(FORK_RPC) > /dev/null
	@cast send $(TUSD8) "configureMinter(address,uint256)" $(TUSD8_MM) 1000000000000000 --from $(TUSD8_MM) --unlocked --rpc-url $(FORK_RPC) > /dev/null
	@cast send $(TUSD8) "mint(address,uint256)" $(TO) $$(cast parse-units $(AMOUNT) 6) --from $(TUSD8_MM) --unlocked --rpc-url $(FORK_RPC) > /dev/null
	@echo "Funded $(TO) on fork $(FORK_CHAIN): tUSD8 raw balance = $$(cast call $(TUSD8) 'balanceOf(address)(uint256)' $(TO) --rpc-url $(FORK_RPC))"

dev: ## Start Next.js web application on http://localhost:3000
	pnpm dev

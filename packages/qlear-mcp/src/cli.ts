#!/usr/bin/env node
import { QlearMcpServer } from "./server.js";

const server = new QlearMcpServer();
server.attachStdio(process.stdin, process.stdout);

import { createDropboxConsumer, createQuickBooksConsumer, type HttpClient, type TokenProvider } from "@a2z/connectors";
import type { Consumer } from "@a2z/core-sdk";
import { erpConsumer } from "@a2z/mod-erp";

/** Composition root: every consumer the suite runs. Add new modules and connectors here. */
export function buildConsumers(deps: { tokens: TokenProvider; http?: HttpClient }): Consumer[] {
  return [erpConsumer, createQuickBooksConsumer(deps), createDropboxConsumer(deps)];
}

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { selectLatestArticle, type FinnhubArticle } from "./news.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const articles: FinnhubArticle[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../fixtures/finnhub-news-nflx.json"), "utf-8"));

describe("selectLatestArticle (offline, recorded Finnhub company-news fixture)", () => {
  it("picks the most recent article by datetime", () => {
    const item = selectLatestArticle(articles);
    expect(item).not.toBeNull();

    const maxDatetime = Math.max(...articles.map((a) => a.datetime));
    expect(Date.parse(item!.publishedAt)).toBe(maxDatetime * 1000);
  });

  it("maps headline and url straight through", () => {
    const item = selectLatestArticle(articles);
    const expected = articles.reduce((a, b) => (a.datetime > b.datetime ? a : b));
    expect(item!.headline).toBe(expected.headline);
    expect(item!.url).toBe(expected.url);
  });

  it("returns null for an empty article list", () => {
    expect(selectLatestArticle([])).toBeNull();
  });
});

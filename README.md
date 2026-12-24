# NarrativeLab

**How long does a narrative live?** Every cycle has its stories: ICOs, NFTs, memecoins, DeepSeek. They blow up, everybody's talking about them, and then most of the crowd moves on. NarrativeLab puts a number on that. It looks at how many people read a story's Wikipedia article and works out when it caught on, when it peaked, how fast attention drained and whether it came back.

![The front page: each narrative drawn as a shape that swells and thins with its readership](docs/screenshot.png)

Try it live: https://beautyofhelin.github.io/NarrativeLab/

> Wikipedia readership is a **proxy for public attention**. It is not price, trading volume or social media activity. Nothing here is financial advice or a prediction.

## What you can do

- See crypto and tech narratives side by side, each one drawn from its own readership. Line them up by date, or by their peak.
- Open one and read its peak date, rise time, half-life, revivals and where it stands now, each with a plain sentence.
- Type in any topic. The page finds the English Wikipedia article, grabs its history and measures it the same way.
- Compare two or three, lined up on their peak day.
- Copy a link that reopens the same view with the same data, or download an image card.

## A few things that stood out

- **Dogecoin's fake peak.** In early April 2022 the Dogecoin article jumped from under 2,000 views a day to about 190,000 on mobile web, while desktop stayed flat. Left in, that would have shown up as Dogecoin's all-time peak. It's likely automated traffic, so it gets corrected (see below).
- **Most waves fade fast.** Half of the 21 waves on the front page lost half their extra attention within 9 days of the peak.
- **Some hang on much longer.** DeepSeek's half-life was 5 days. Web3's was 57 days.

## The data

It all comes from the [Wikimedia Pageviews API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/concepts/page-views.html). It's free, needs no key, has daily counts from 1 July 2015 and is released as CC0. New days usually show up about a day later. Requests go out one at a time with a short pause, and Wikimedia's [rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits) can change.

The front page loads from a saved copy in `data/snapshot.json`. It shows the date of that copy, fetches newer days when there should be some, and tells you plainly if that fails.

One thing if you're building on this: the Pageviews API answers ordinary browser requests from any origin, but it rejects the preflight request that a custom header triggers. So the site doesn't add any headers.

## Method

The measuring code lives in [`src/measure.js`](src/measure.js) and doesn't depend on anything else. Here's what each term means, exactly:

| Term | Definition |
| --- | --- |
| Daily readers | Views marked `user` (not declared bots) of one English Wikipedia article: desktop + mobile web + mobile app. |
| Platform correction | See below. |
| Curve | Centred 7-day rolling median of daily readers. |
| Quiet level | The 20th percentile of the curve over all the data. |
| Peak | The first highest point of the curve. |
| Extra attention | Curve minus quiet level. |
| Rise | Days from the last day before the peak with extra attention at or under 10% of the peak's, to the peak. |
| Half-life | Days from the peak to the first day with extra attention at or under 50% of the peak's. |
| Revival | After the peak and after falling to 50% or less: extra attention at least doubles from its low and reaches 25% of the peak's. It ends when it loses half of its own height. |
| Now | Median of the last 28 days of the curve. |
| No clear wave | The peak is less than twice the quiet level. No rise or half-life is reported. |
| Too few readers | The curve never reaches 50 a day, or there are under 60 days of data. |

### Platform correction

Some automated traffic gets counted as human. The Dogecoin jump in April 2022 above is the clearest example.

So each day gets compared with a typical day for that platform (median of 60 days either side, at least 10). If desktop or mobile web is at least 4 times its typical level **and** at least 5 times further up than the other, and has over 500 views, it's scaled back so it moves like the other one. The site tells you how many days and views were affected, and you can switch on the reported counts to see them.

It's a rule of thumb, though. It can miss likely automated traffic that hits both platforms, and it can trim a real event that only reached one.

### Renamed articles

Views are stored under whatever title a page had on that day. NarrativeLab reads the move notes in the article's edit history and counts the earlier days under the earlier title. A move only counts if the old title had more readers than the new one in the 30 days before it, which skips vandalism and unrelated titles.

## Limits

- **It's a proxy.** People read encyclopedias for all kinds of reasons. Price, volume and posts can move very differently.
- **English Wikipedia only.**
- **Some articles are wider than the story.** "Solana" covers a whole network, "Artificial intelligence" and "Quantum computing" whole fields, "Metaverse" includes fiction and games, and "Play-to-earn" points to the article on blockchain games.
- **Born hot.** Some pages were created during the wave (GameStop short squeeze, Shiba Inu), so you can't see the rise.
- **One big peak sets the scale.** Smaller waves before or after it can fall under the revival line.
- **Redirected names.** Some topics don't have their own article ("Bitcoin halving" goes to "Bitcoin protocol"). The site tells you which article it measured. Views of the redirect pages themselves aren't added in.
- **Recent days can move.** The curve and the correction look at days on both sides, so the newest values can change as more data comes in.
- **Renames** are only as good as the move notes in the edit history. Merged articles aren't followed.
- **Peaks aren't forecasts.** A half-life only describes what already happened.

## Run it

No build step, no packages. Serve the folder with any static server:

```sh
python3 -m http.server 8000
# open http://localhost:8000/
```

Run the tests (Node 20 or newer):

```sh
node --test
```

Rebuild the saved copy (takes a few minutes):

```sh
node scripts/make-snapshot.mjs
```

The list of narratives on the front page is in [`src/narratives.js`](src/narratives.js).

## Credits and licence

Code: [MIT](LICENSE). Readership data: Wikimedia Pageviews API, CC0. The page uses your system fonts and doesn't bundle any third-party code.

Independent project, not affiliated with or endorsed by Wikimedia or any project or company named in it.

Contact: beautyofhelin@gmail.com

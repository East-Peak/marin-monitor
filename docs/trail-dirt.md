# Trail dirt

A drying clock for Marin trails: `src/lib/dashboard/trail-dirt.ts`, fed by `src/lib/api/marin/trail-weather.ts`.
It answers two questions, for two kinds of trail: what is the dirt like now, and until about when?

## Input

Open-Meteo's hourly rain and reference evapotranspiration (how much a lawn would lose to sun, wind and
dry air), 61 days back and a full week ahead, at one point above Fairfax. The same model runs through the past
and the forecast. A gap in the past fails the read: a missing hour is never taken as dry.

## The model

Rain fills a thin top layer inside the topsoil. What the topsoil can't hold is surplus, which is mud until
it drains. Then the top layer dries, through hero dirt to firm. A long dry spell ends in dust.

So a little rain on dry ground is hero at once, the same rain on wet ground is mud, and more rain is mud
for longer. Slow trails stay muddy longer and then hold hero longer.

## Where the numbers come from

| Number                  | Value                           | Basis                                                         |
| ----------------------- | ------------------------------- | ------------------------------------------------------------- |
| Top layer               | 9 mm                            | FAO-56, readily evaporable water for loam                     |
| Topsoil                 | 19.2 mm                         | FAO-56 formula with Marin's Tocaloma loam (SSURGO), top 10 cm |
| Bare damp soil dries at | 1.2 x reference                 | FAO-56                                                        |
| Quick trails drain      | 1 inch a day                    | A local riders' rule of thumb ("1 inch = 1 day")              |
| Slow trails drain       | 1 inch in 2 days                | Our judgment                                                  |
| Slow trails dry at      | 0.4 of open ground              | Our judgment                                                  |
| Hero starts at          | 1.9 mm in the top layer         | Our judgment                                                  |
| Dust                    | three topsoils' worth of drying | Our judgment                                                  |
| Drainage starts         | after 12 dry hours              | Our judgment                                                  |

We found no study of bike grip against soil moisture, and no public record of Marin trail conditions we
could check against. The page gives no accuracy figure for that reason.

## Known limits

- Rain is dated by the hour it fell, and any hour the forecast gives rain reads as raining.
- One weather point stands for the whole county, and it is a weather model's rain, not a gauge's.
- A trail under trees can dry quicker than an open one, because the canopy catches rain. The labels lead
  with quick and slow, not sun and shade, for that reason.
- About 0.8 in on dusty ground shows as hero, not mud, even just after the rain.
- In a wet January, slow trails can read muddy for three weeks.

## What it never does

Say a trail is open, or call it hero while it rains.

# DC Works Map

Explore Washington, DC capital projects, 311 requests, pavement repairs, and Metro improvements on one map. Agency sources and coverage limits appear in the map’s **Data sources** panel.

[Open the public map](https://womerscott-lab.github.io/DC_Builder-Hub/)

The static site lives in `docs/`. GitHub Actions publishes changes to that directory from `main` to GitHub Pages. For local development, run `python3 -m http.server 3000 --directory docs` from the repository root.

The street map is a December 2026 snapshot of DC Open Data [Roadway Block](https://opendata.dc.gov/datasets/6fcba8618ae744949630da3ea12d90eb), [DC Boundary](https://opendata.dc.gov/datasets/7241f6d500b44288ad983f0942b39663), [Waterbodies](https://opendata.dc.gov/datasets/db65ff0038ed4270acb1435d931201cf), and [parks](https://opendata.dc.gov/datasets/287eaa2ecbff4d699762bbc6795ffdca). The simplified geometry in `docs/dc-basemap.json` is served with the site.

Street names and label positions in `docs/dc-street-labels.json` come from the Roadway Block dataset. Each entry records the name, latitude, longitude, rotation in degrees, and minimum zoom.

The Upcoming work view combines published project milestones, [PaveDC](https://pavedc.ddot.dc.gov/) fiscal-year roadway plans, and sidewalk, alley, and pavement-marking plans for the current and following fiscal years. Milestone notes and locations are sourced from agency project pages and supplemented by the [Ward 6 newsletter](https://www.charlesallenward6.com/newsroom) and the [Mayor’s newsletter archive](https://mayor.dc.gov/newsroom?field_release_type_tid=13). The site shows undated planning entries separately within the same timeline.

The capital map also reads the [DPR Capital Projects dataset](https://opendata.dc.gov/datasets/7eb8f7b4b6414fae80a1962b985a8ae2). DPR funding categories and project budgets come from the published records. The local capital, DPR, and PaveDC fallback inventories were refreshed on December 23, 2026 against the live agency feeds, with earlier snapshots retained in Git history. The 311 view queries its rolling live layer, and the current construction bulletin covers December 11–25.

The [DDOT weekly construction notice](https://ddot.dc.gov/page/weekly-construction-update-homepage) for December 11–25 supplies a selection of mapped roadway locations. The site stops showing the notice after its published end date. The source page lists the full schedule.

Public map comments are posted as [GitHub issues](https://github.com/womerscott-lab/DC_Builder-Hub/issues).

Buildings & parks covers District facilities and public spaces. Bus & roadways covers DDOT transportation work and mapped street utility projects. The Funding view shows published budgets and funding sources with links to agency records. Yay features delivered projects. Bummer covers stalled projects and actionable fixes. Overdue Updates links directly to agency pages and map records for projects with aging schedules or missing decision dates.

Upcoming work opens with dated milestones. Work type, ward, schedule type, and period filters update the map and list together. The Mayor’s Dashboard uses the same agency feeds and snapshots as the map. Its 311 counts cover requests reported in the prior 30 days. The capital chart shows the District’s published FY 2027 and FY 2028 allocations. The permitting section on Bummer compares published project schedules and cites the agency pages.

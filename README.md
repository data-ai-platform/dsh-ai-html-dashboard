# AI HTML Report

Turn a data report conclusion into an HTML report, web page, or dashboard inside DeepSeek Harness. This plugin only handles the conclusion → HTML step: no data analysis, knowledge base selection, PPT or illustration reports, or downloading analysis files.

## What it does

- **Generate HTML from a conclusion**: `html_dashboard_generate` takes a data report conclusion (Markdown or plain text) and asks the data platform to generate an HTML page, appending the instruction and returning the conversation ID.
- **Report style selector**: a selector in the composer tool row picks the report style — Tech Blue (`styleTechBlue`), Academic Report (`styleAcademicReport`), Black Gold Business (`styleBlackGoldBusiness`), Data Dashboard (`styleDataDashboard`), Comic (`styleComic`), Ivory Business (`styleIvoryBusiness`), Cyberpunk (`styleCyberpunk`), or Default (Chinese UI shows 科技蓝风、学术报告风、黑金商务风、数据看板风、漫画风、象牙白商务风、赛博朋克风). The selected style is appended to the `html_dashboard_generate` request sent to the data platform.
- **Wait for generation**: `html_dashboard_poll` waits for the HTML generation message to finish.
- **Locate the HTML artifact**: `html_dashboard_fetch_artifact` finds the generated HTML file from the generation conclusion and returns its artifact card and data platform link.
- **Preview in DSH**: open the generated HTML in the sidebar from the artifact card; the plugin serves the same-origin preview.
- **Artifacts panel**: a global “HTML Dashboards” entry in the left sidebar opens a tab bar — **Overview** first, then one tab per generated HTML report named from the page's `<title>` (falling back to a humanized file name). Clicking a report tab loads that HTML inline in the panel; Overview lists every artifact with Preview, a data platform link, and Remove from list.
- **Sign in once**: use the data platform OAuth login (or save a personal token) before generating.

This plugin does not run analysis, list knowledge bases, generate PPT or illustrated reports, or provide download links for analysis files.

## How to use

Give the plugin a conclusion and ask for HTML, for example:

- “Generate an HTML dashboard from this data report conclusion: …”
- “把上面这份经营分析结论做成一个数据看板”

If you only have a question and no conclusion yet, get the conclusion from your data analysis tool first, then use this plugin to turn it into HTML.

## Workflow

`html_dashboard_generate` → `html_dashboard_poll` → `html_dashboard_fetch_artifact` → view or edit on the data platform (or preview the HTML in DSH).

## Sign in

Sign in from the plugin page in DSH; the browser authorization is saved automatically. When it expires, the plugin page prompts you to sign in again. You can also save a personal token and let the assistant call `html_dashboard_set_token`.

## Interface language

Follows the DSH interface language; Chinese and English are supported.

## Compatibility

This plugin registers the same `html_dashboard_*` tools, `data-report-html` skill, report-style selector, and `tool.call.toolview` slots as `dsh-ai-data-dashboard`. Enable only one of the two: if both are enabled, the client slot registry rejects the duplicate registration and the tool registry reports an invalid composition. `dsh-ai-data-dashboard` is the superset (it also provides the semantic-library, knowledge-item, and data-connection tools); enable this standalone plugin instead when you only need the HTML report workflow.

## Installation

In DSH, install the plugin package (`.tgz`) from **Plugins → Add plugin**, or point it at a local directory; then enable it in the plugin list.

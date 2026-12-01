# Local usage and feedback

Add `"localUsage": true` at the top level of the installed boat.json and reload. This enables continuous capture on that installation with no per-session prompt. Setup offers **Comment on an area**. Tap an element or drag around a region and save the comment. The ten most recent comments remain visible in Setup. Interaction batches contain viewport coordinates, element identifiers, timestamps and interaction types. Movement is sampled at most once per 80 ms. Text entry records the interaction type only. Explicit feedback includes the submitted text. Each visible 600-frame window contributes a timing sample.

The browser stores up to 500 batches of 200 events per installation. Setup exports the device's pending batches. Explicit comments also persist separately on the device until site data is cleared. On a private Signal K server, install the optional plugin from `tools/usage-plugin` into the server's plugin directory using its normal npm install procedure, then enable the plugin. The dashboard sends pending batches only to that server's same-origin plugin endpoint. The plugin stores day directories in its Signal K plugin data directory under `usage/` and expires directories older than seven days. Treat the server and its local network as trusted. Keep exports and reviews outside this repo.

## Run the reviewer

Use Python 3.9 or newer and a local OpenAI-compatible model server, such as llama.cpp bound to loopback. Start the model with sufficient context for the instrument components and feedback. Run the reviewer on the same machine as the model, with local access to the collector directory or an exported JSON file.

```sh
python3 tools/review_usage.py /private/path/usage /private/path/reports --model local --port 8080 --interval 900
```

The process reviews changed evidence every 15 minutes while running. Omitting `--model` produces deterministic interaction summaries. Omitting `--interval` runs once. The reviewer only sends data to IPv4 loopback. Each distinct input generates a private JSON report and, if the model supplies applicable edits, a candidate patch to Svelte instrument components. Inspect and test patches before applying them to the product. The reviewer has no deployment credentials or live-vessel control.

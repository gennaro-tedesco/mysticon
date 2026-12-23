# AGENTS.md

## Project Overview

This project is a **StarDict dictionary for _The Second Apocalypse_** by R. Scott Bakker.

The goal is to build dictionary entries for the series in a format suitable for StarDict ingestion, while strictly following the sourcing and editorial rules below.

______________________________________________________________________

## Non-Negotiable Rules

### 1. Source of truth

The **only** permitted source of information is:

- `https://secondapocalypse.fandom.com/wiki/Second_Apocalypse_Wiki`

For each entry, the page to consult is:

- `https://secondapocalypse.fandom.com/wiki/<entry>`

Use the wiki API endpoint to access it:

- `https://secondapocalypse.fandom.com/api.php`

Do not use any other source.
Do not use background knowledge.
Do not infer missing details from the novels, from memory, from other wikis, from forums, or from LLM priors.

If an entry's individual wiki page does not exist, use only its short description from the wiki's `Character list` page. If neither source supports a claim, that claim must not be added.

______________________________________________________________________

### 2. Entry format

All entries must be written in **StarDict-compatible format**.

Each file must satisfy all of these conditions:

- entries are valid for StarDict processing
- entries are sorted **alphabetically**
- synonyms are presented as `Name|Synonym\tab definition...`

Alphabetical ordering is mandatory for every file.

______________________________________________________________________

### 3. Content policy for summaries

For each entry, produce a summary based **only** on the corresponding wiki page.

The summary must be:

- thorough
- lore-rich
- clearly written
- strictly derived from the wiki page
- **absolutely spoiler-free**

This spoiler-free rule is mandatory.

#### Spoiler-free constraints

Do **not** include:

- deaths
- betrayals
- secret identities revealed later
- end-state outcomes
- major plot twists
- late-series revelations
- future allegiances or transformations
- any event that would meaningfully spoil discovery for a new reader

When in doubt, omit the detail.

The summary should focus on safe material such as:

- who or what the subject is
- role, title, affiliation, origin, or location
- personality, reputation, and presence
- non-spoilery contextual lore
- relationships only when they are safe and non-revelatory

Prefer conservative summarization over accidental spoilers.

______________________________________________________________________

## Workflow for each entry

### Step 1: Resolve the target page

Construct the page as:

- `https://secondapocalypse.fandom.com/wiki/<entry>`

Read only that page through the wiki API.
Confirm that the API response resolves to an existing page and does not contain a `missing` marker.
If the page is missing, use only the entry's short description from `https://secondapocalypse.fandom.com/wiki/Character_list` and do not expand it with inferred details.
If the entry is absent or ambiguous there as well, stop and report the issue instead of guessing.

______________________________________________________________________

### Step 2: Draft the entry

Write a StarDict entry for the subject.

Requirements:

- headword matches the subject name
- summary is based only on the page content
- wording is spoiler-free
- summary is substantial rather than minimal
- no external facts are introduced
- no invented lore is allowed

______________________________________________________________________

### Step 3: Preserve ordering

After adding or editing entries, ensure the file remains alphabetically sorted.

Sorting must be checked before considering the task complete.

______________________________________________________________________

### Step 4: Run duplicate detection

After writing the dictionary entry, run:

```sh
lua ../duplicates.lua .
```

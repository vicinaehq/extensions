# Public Source Reader

Find a public page, read a plain-text preview inside Vicinae, and copy its original URL.

## Setup

Install the [WebRouter](https://github.com/Nimbleway/webrouter) CLI and put its executable on Vicinae’s PATH. With uv installed, run:

```sh
uv tool install --python '>=3.11' webrouter==0.17.0
```

Open **Find and Read a Public Source** and submit a query. Select a result and choose **Read Selected Page**. The preview displays up to 24,000 characters. Use **Copy Source URL** or **Open Source in Browser** for the original.

Search runs only after you submit. WebRouter sends the query to public search providers and the selected URL to an extraction provider when you choose to read it. Each command runs with a temporary home and working directory and does not inherit provider credentials. The keyless providers may rate-limit requests. [WebRouter documentation](https://docs.webrouter.net/)

<!-- Improved compatibility of back to top link: See: https://github.com/othneildrew/Best-README-Template/pull/73 -->
<a name="readme-top"></a>
<!--
*** Thanks for checking out the Best-README-Template. If you have a suggestion
*** that would make this better, please fork the repo and create a pull request
*** or simply open an issue with the tag "enhancement".
*** Don't forget to give the project a star!
*** Thanks again! Now go create something AMAZING! :D
-->



<!-- PROJECT SHIELDS -->
<!--
*** I'm using markdown "reference style" links for readability.
*** Reference links are enclosed in brackets [ ] instead of parentheses ( ).
*** See the bottom of this document for the declaration of the reference variables
*** for contributors-url, forks-url, etc. This is an optional, concise syntax you may use.
*** https://www.markdownguide.org/basic-syntax/#reference-style-links
-->
[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]


<!-- PROJECT LOGO -->
<br />
<div align="center">
  <a href="https://github.com/PrimalHQ/primal-web-app">
    <img src="public/public/primal-logo-large.png" alt="Logo" width="80" height="80">
  </a>

<h3 align="center">Primal</h3>

  <p align="center">
    Featuring easy onboarding, fast & snappy UI, ability to explore Nostr, and create & manage custom feeds
    <br />
    <a href="https://github.com/PrimalHQ/primal-web-app"><strong>Explore the docs »</strong></a>
    <br />
    <br />
    <a href="https://github.com/PrimalHQ/primal-web-app">View Demo</a>
    ·
    <a href="https://github.com/PrimalHQ/primal-web-app/issues">Report Bug</a>
    ·
    <a href="https://github.com/PrimalHQ/primal-web-app/issues">Request Feature</a>
  </p>
</div>



<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#built-with">Built With</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#setup">Setup</a></li>
        <li><a href="#development">Development</a></li>
      </ul>
    </li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
  </ol>
</details>



<!-- ABOUT THE PROJECT -->
## About The Project

<div align="center">
    <img src="public/public/primal-web-banner.jpg" alt="iPhone Screenshot">
</div>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Built With

[![Solidjs][Solidjs]][Solidjs-url]

[![Typescript][Typescript]][Typescript-url]

[![Sass][Sass]][Sass-url]

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- GETTING STARTED -->
## Getting Started

### Setup

Clone this repo then run the following commands:
- `npm install` (to install dependencies)
- `npm run dev` (to stand a local instance)

The caching service and the upload server urls can be configured with the following two environment variables which could be passed in via command line or read from the `.env` file:
- `PRIMAL_CACHE_URL` (caching service websocket url)
- `PRIMAL_UPLOAD_URL` (upload server websocket url)

### Note translation

In **Settings → Appearance → Note translation**, choose the target language. Notes
prefer the browser's [Language Detector and Translator APIs](https://developer.chrome.com/docs/ai/translator-api)
when both APIs and the language-pair models are already available. Detection and
translation stay on-device, with no network requests or model downloads initiated
by the app. This currently requires a supporting browser in a secure context;
API presence alone does not guarantee that models or every language pair are ready.

Optionally configure a LibreTranslate-compatible service URL (either its base URL
or `/translate` URL) as a fallback when local APIs/models or the language pair are
unavailable. Use a trusted [keyless instance](https://docs.libretranslate.com/community/mirrors/)
or [self-host LibreTranslate](https://docs.libretranslate.com/guides/installation/)
without API keys, for example `libretranslate --host 127.0.0.1 --load-only en,es,fr`
at `http://localhost:5000`. Other hosts must use HTTPS and permit browser requests
with CORS. This client deliberately has no default external provider or paid-key setup.

Preferences are saved locally per account, including a separate anonymous setting;
the target defaults to the browser language. Click **Translate** below an individual
note to translate it inline, then **Show original** to switch back. Loading and
retryable errors are displayed below that note. Without local API support or a
configured service, **Translate** opens the preferences. Leave the service URL
empty for on-device-only translation. A local translation error keeps the original
note visible; it does not silently retry with the external service.

Only the fallback sends prose to the selected service, which can see the reader's
IP address. URLs, Nostr references, mentions, hashtags, emoji shortcodes and payment
tokens are kept locally and restored verbatim on both translation paths. No account
information, cookies or referrer are sent. Translations use the existing escaped
note renderer and a bounded in-memory cache; note text is not saved to storage.
The service boundary is `src/lib/translation.ts`.

Run the focused, mocked-service regression checks with `npm run test:translation`.

### Development

This code is still very much a work-in-progress. Expect major changes of the structure and logic to be happening somewhat frequently.
Major features are still missing.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTRIBUTING -->
## Contributing

Read more about contributions in [CONTRIBUTING.md](CONTRIBUTING.md).

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- LICENSE -->
## License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTACT -->
## Contact

- Moysie - [@moysie](https://primal.net/moysie)

Project Link: [https://github.com/PrimalHQ/primal-web-app](https://github.com/PrimalHQ/primal-web-app)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & IMAGES -->
<!-- https://www.markdownguide.org/basic-syntax/#reference-style-links -->
[contributors-shield]: https://img.shields.io/github/contributors/PrimalHQ/primal-web-app.svg?style=for-the-badge
[contributors-url]: https://github.com/PrimalHQ/primal-web-app/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/PrimalHQ/primal-web-app.svg?style=for-the-badge
[forks-url]: https://github.com/PrimalHQ/primal-web-app/network/members
[stars-shield]: https://img.shields.io/github/stars/PrimalHQ/primal-web-app.svg?style=for-the-badge
[stars-url]: https://github.com/PrimalHQ/primal-web-app/stargazers
[issues-shield]: https://img.shields.io/github/issues/PrimalHQ/primal-web-app.svg?style=for-the-badge
[issues-url]: https://github.com/PrimalHQ/primal-web-app/issues
[license-shield]: https://img.shields.io/github/license/PrimalHQ/primal-web-app.svg?style=for-the-badge
[license-url]: https://github.com/PrimalHQ/primal-web-app/blob/master/LICENSE.txt
[product-screenshot]: https://primal.net/assets/primal_iphone-834937d2.png
[Solidjs]: https://img.shields.io/badge/solid-000000?style=for-the-badge&logo=solid&logoColor=white
[Solidjs-url]: https://www.solidjs.com
[Typescript]: https://img.shields.io/badge/typescript-000000?style=for-the-badge&logo=typescript&logoColor=white
[Typescript-url]: https://www.typescriptlang.org
[Sass]: https://img.shields.io/badge/sass-000000?style=for-the-badge&logo=sass&logoColor=white
[Sass-url]: https://sass-lang.com

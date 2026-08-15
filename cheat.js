(async () => {

    // ============================================================
    // GROQ API
    // ============================================================

    async function askGroq(words, letter, apiKey) {

        let response;

        try {
            response = await fetch(
                "https://api.groq.com/openai/v1/chat/completions",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${apiKey}`
                    },

                    body: JSON.stringify({
                        model: "llama-3.3-70b-versatile",

                        temperature: 0.2,

                        messages: [
                            {
                                role: "system",

                                content: `
Du bist ein Assistent für ein deutsches Wortspiel.

Deine Aufgabe ist es, für jede Kategorie ein passendes deutsches Wort zu finden.

Regeln:

- Jede Kategorie muss genau einmal beantwortet werden.
- Die Kategorie muss exakt übernommen werden.
- Jede Antwort muss mit dem angegebenen Buchstaben beginnen.
- Verwende echte und bekannte deutsche Begriffe.
- Verwende soweit wie möglich Orte, Flüsse usw. aus Deutschland.
- Gib eher gewöhnliche als ungewöhnliche Antworten.
- Gib zeitgerechte und umgangssprachliche Antworten.
- Keine Erklärungen.
- Keine zusätzlichen Texte.
- Antworte ausschließlich mit gültigem JSON.
- Das JSON muss genau dieses Format haben:

{
    "answers": [
        {
            "category": "Kategorie",
            "answer": "Antwort"
        }
    ]
}
`
                            },

                            {
                                role: "user",

                                content: `
Buchstabe: ${letter}

Kategorien:
${JSON.stringify(words)}
`
                            }
                        ],

                        response_format: {
                            type: "json_object"
                        }
                    })
                }
            );

        } catch (error) {

            console.error("Groq Fetch Error:", error);

            const networkError =
                new Error("🌐 Netzwerkfehler");

            networkError.type =
                "NETWORK_ERROR";

            throw networkError;
        }


        let data;

        try {

            data = await response.json();

        } catch (error) {

            console.error("Groq JSON Error:", error);

            throw new Error(
                "⚠️ Ungültige Serverantwort"
            );
        }


        if (!response.ok) {

            console.error(
                `Groq API Error ${response.status}:`,
                data
            );

            let message;
            let type;

            switch (response.status) {

                case 400:
                    message = "⚙️ Ungültige Anfrage";
                    type = "BAD_REQUEST";
                    break;

                case 401:
                    message = "🔑 Groq API-Key ungültig";
                    type = "INVALID_API_KEY";
                    break;

                case 403:
                    message = "🚫 Zugriff verweigert";
                    type = "FORBIDDEN";
                    break;

                case 404:
                    message = "🔍 Modell nicht gefunden";
                    type = "MODEL_NOT_FOUND";
                    break;

                case 408:
                    message = "⏱️ Anfrage abgelaufen";
                    type = "TIMEOUT";
                    break;

                case 409:
                    message = "⚠️ Anfragekonflikt";
                    type = "CONFLICT";
                    break;

                case 413:
                    message = "📦 Anfrage zu groß";
                    type = "PAYLOAD_TOO_LARGE";
                    break;

                case 429:
                    message = "⏳ Rate-Limit erreicht";
                    type = "RATE_LIMIT";
                    break;

                case 500:
                    message = "🔥 Groq-Serverfehler";
                    type = "SERVER_ERROR";
                    break;

                case 502:
                    message = "🔥 Groq nicht erreichbar";
                    type = "BAD_GATEWAY";
                    break;

                case 503:
                    message = "🔧 Groq momentan nicht verfügbar";
                    type = "SERVICE_UNAVAILABLE";
                    break;

                case 504:
                    message = "⏱️ Groq-Anfrage abgelaufen";
                    type = "GATEWAY_TIMEOUT";
                    break;

                default:
                    message =
                        `❌ API-Fehler (${response.status})`;
                    type = "UNKNOWN_ERROR";
            }

            const apiError =
                new Error(message);

            apiError.type =
                type;

            apiError.status =
                response.status;

            apiError.details =
                data;

            throw apiError;
        }


        if (
            !data.choices ||
            !data.choices[0] ||
            !data.choices[0].message ||
            !data.choices[0].message.content
        ) {

            console.error(
                "Unexpected Groq response:",
                data
            );

            throw new Error(
                "⚠️ Keine gültige Antwort erhalten"
            );
        }


        let result;

        try {

            result = JSON.parse(
                data.choices[0]
                    .message
                    .content
            );

        } catch (error) {

            console.error(
                "Groq JSON Parse Error:",
                data
            );

            throw new Error(
                "⚠️ Antwort konnte nicht verarbeitet werden"
            );
        }


        if (
            !result ||
            !Array.isArray(result.answers)
        ) {

            console.error(
                "Invalid answer format:",
                result
            );

            throw new Error(
                "⚠️ Ungültiges Antwortformat"
            );
        }


        return result.answers;
    }



    // ============================================================
    // GROQ REROLL
    // ============================================================

    async function rerollAnswer(
        category,
        letter,
        previousAnswer,
        apiKey
    ) {

        let response;

        try {

            response = await fetch(
                "https://api.groq.com/openai/v1/chat/completions",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `Bearer ${apiKey}`
                    },

                    body: JSON.stringify({

                        model:
                            "llama-3.3-70b-versatile",

                        temperature:
                            0.5,

                        messages: [

                            {
                                role: "system",

                                content: `
Du bist ein Assistent für das deutsche Wortspiel Stadt-Land-Fluss.

Finde eine NEUE passende Antwort für die angegebene Kategorie.

Regeln:

- Die Antwort muss mit dem angegebenen Buchstaben beginnen.
- Die Kategorie muss exakt übernommen werden.
- Die Antwort muss ein echtes und bekanntes deutsches Wort sein.
- Verwende möglichst gewöhnliche und zeitgemäße Begriffe.
- Verwende bei Orten, Flüssen usw. möglichst bekannte deutsche Beispiele.
- Die vorherige Antwort darf NICHT erneut verwendet werden.
- Keine Erklärungen.
- Keine zusätzlichen Texte.
- Antworte ausschließlich mit gültigem JSON.

Format:

{
    "category": "Kategorie",
    "answer": "Neue Antwort"
}
`
                            },

                            {
                                role: "user",

                                content: `
Buchstabe: ${letter}

Kategorie: ${category}

Vorherige Antwort:
${previousAnswer}

Finde eine andere Antwort als "${previousAnswer}".
`
                            }

                        ],

                        response_format: {
                            type: "json_object"
                        }

                    })
                }
            );

        } catch (error) {

            console.error(
                "Groq Reroll Fetch Error:",
                error
            );

            throw new Error(
                "🌐 Netzwerkfehler beim Reroll"
            );
        }


        let data;

        try {

            data =
                await response.json();

        } catch (error) {

            throw new Error(
                "⚠️ Ungültige Serverantwort"
            );
        }


        if (!response.ok) {

            console.error(
                "Groq Reroll Error:",
                data
            );

            if (
                response.status === 401
            ) {
                throw new Error(
                    "🔑 Groq API-Key ungültig"
                );
            }

            if (
                response.status === 429
            ) {
                throw new Error(
                    "⏳ Rate-Limit erreicht"
                );
            }

            throw new Error(
                `❌ API-Fehler (${response.status})`
            );
        }


        if (
            !data.choices ||
            !data.choices[0] ||
            !data.choices[0].message ||
            !data.choices[0].message.content
        ) {

            throw new Error(
                "⚠️ Keine gültige Antwort erhalten"
            );
        }


        let result;

        try {

            result =
                JSON.parse(
                    data.choices[0]
                        .message
                        .content
                );

        } catch (error) {

            throw new Error(
                "⚠️ Antwort konnte nicht verarbeitet werden"
            );
        }


        if (
            !result ||
            !result.category ||
            !result.answer
        ) {

            throw new Error(
                "⚠️ Ungültiges Antwortformat"
            );
        }


        // Sicherheit: Falls Groq trotzdem dieselbe
        // Antwort zurückgibt, erneut versuchen.

        if (
            result.answer.trim().toLowerCase() ===
            previousAnswer.trim().toLowerCase()
        ) {

            throw new Error(
                "⚠️ Groq hat erneut dieselbe Antwort geliefert."
            );
        }


        return result;
    }



    // ============================================================
    // WEBSITE AUSLESEN
    // ============================================================

    class CheatJs {

        getWords() {

            return [
                ...document.querySelectorAll(
                    ".input-group-text span"
                )
            ]

                .map(
                    span =>
                        span.textContent.trim()
                )

                .filter(Boolean);
        }


        getLetter() {

            // Zuerst gezielt nach dem Buchstaben-Badge suchen
            const badges =
                document.querySelectorAll(
                    "span.badge"
                );


            for (const span of badges) {

                const text =
                    span.textContent
                        .trim()
                        .replace(/\s+/g, " ");


                // Unterstützt z.B.:
                // "Buchstabe: *A"
                // "Buchstabe: A"
                // "Buchstabe: * Ä"
                // "Buchstabe: B"
                const match =
                    text.match(
                        /Buchstabe\s*:\s*\*?\s*([A-ZÄÖÜ])/iu
                    );


                if (match) {

                    return match[1]
                        .toLocaleUpperCase("de-DE");
                }
            }


            // Fallback: gesamten Seiteninhalt durchsuchen
            const bodyText =
                document.body.innerText
                    .replace(/\s+/g, " ");


            const match =
                bodyText.match(
                    /Buchstabe\s*:\s*\*?\s*([A-ZÄÖÜ])/iu
                );


            return match
                ? match[1].toLocaleUpperCase("de-DE")
                : null;
        }
    }



    // ============================================================
    // HTML ESCAPE
    // ============================================================

    function escapeHtml(value) {

        return String(value)

            .replaceAll(
                "&",
                "&amp;"
            )

            .replaceAll(
                "<",
                "&lt;"
            )

            .replaceAll(
                ">",
                "&gt;"
            )

            .replaceAll(
                '"',
                "&quot;"
            )

            .replaceAll(
                "'",
                "&#039;"
            );
    }



    // ============================================================
    // UI ERSTELLEN
    // ============================================================

    function createUI() {

        if (
            document.getElementById(
                "groq-cheat-ui"
            )
        ) {
            return;
        }


        const container =
            document.createElement(
                "div"
            );

        container.id =
            "groq-cheat-ui";


        container.innerHTML = `

            <div class="groq-header">

                <span>
                    StadtLandFluss.cool - Cheat Engine
                </span>

                <button
                    id="groq-minimize"
                    title="Minimieren"
                >
                    −
                </button>

            </div>


            <div class="groq-content">

                <label>
                    Groq API Key
                </label>


                <input
                    id="groq-api-key"
                    type="password"
                    placeholder="API Key eingeben..."
                    autocomplete="off"
                >


                <a
                    href="https://console.groq.com/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="groq-api-link"
                >
                    API-Key erstellen →
                </a>


                <div class="groq-info">

                    <div>

                        <span class="groq-label">
                            Buchstabe:
                        </span>

                        <span id="groq-letter">
                            -
                        </span>

                    </div>


                    <div>

                        <span class="groq-label">
                            Kategorien:
                        </span>

                        <span id="groq-category-count">
                            -
                        </span>

                    </div>

                </div>


                <button
                    id="groq-generate"
                >
                    Generate Answers
                </button>


                <div
                    id="groq-status"
                ></div>


                <div
                    id="groq-results"
                ></div>

            </div>
        `;


        document.body.appendChild(
            container
        );



        // ========================================================
        // CSS
        // ========================================================

        const style =
            document.createElement(
                "style"
            );


        style.textContent = `

            #groq-cheat-ui {

                position: fixed;

                top: 20px;
                right: 20px;

                width: 350px;

                background: #18181b;

                color: #fff;

                border: 1px solid #3f3f46;

                border-radius: 12px;

                box-shadow:
                    0 10px 40px
                    rgba(0, 0, 0, 0.4);

                z-index: 999999;

                font-family:
                    Arial,
                    sans-serif;

                font-size: 14px;

                overflow: hidden;
            }


            .groq-header {

                display: flex;

                justify-content:
                    space-between;

                align-items: center;

                padding:
                    12px 15px;

                background:
                    #27272a;

                font-weight: bold;

                font-size: 15px;
            }


            #groq-minimize {

                border: none;

                background:
                    transparent;

                color: white;

                font-size: 20px;

                cursor: pointer;

                padding: 0 5px;
            }


            .groq-content {

                padding: 15px;
                max-height: calc(100vh - 80px);
                overflow-y: auto;
                box-sizing: border-box;
            }


            .groq-content label {

                display: block;

                margin-bottom: 6px;

                color: #a1a1aa;
            }


            #groq-api-key {

                box-sizing: border-box;

                width: 100%;

                padding: 10px;

                border-radius: 7px;

                border:
                    1px solid #52525b;

                background: #09090b;

                color: white;

                outline: none;

                margin-bottom: 6px;
            }


            #groq-api-key:focus {

                border-color:
                    #f97316;
            }


            .groq-api-link {

                display: block;

                margin-bottom: 12px;

                color: #fb923c;

                font-size: 12px;

                text-decoration: none;
            }


            .groq-api-link:hover {

                color: #fdba74;

                text-decoration: underline;
            }


            .groq-info {

                display: flex;

                justify-content:
                    space-between;

                margin-bottom: 12px;

                padding: 10px;

                background: #27272a;

                border-radius: 7px;
            }


            .groq-label {

                color: #a1a1aa;
            }


            #groq-letter {

                color: #fb923c;

                font-weight: bold;
            }


            #groq-category-count {

                color: #fb923c;

                font-weight: bold;
            }


            #groq-generate {

                width: 100%;

                padding: 11px;

                border: none;

                border-radius: 7px;

                background: #ea580c;

                color: white;

                font-weight: bold;

                cursor: pointer;

                transition:
                    background 0.15s;
            }


            #groq-generate:hover {

                background: #c2410c;
            }


            #groq-generate:disabled {

                background: #52525b;

                cursor: not-allowed;
            }


            #groq-status {

                margin-top: 10px;

                white-space: pre-wrap;

                font-size: 12px;

                line-height: 1.4;
            }


            .groq-error {

                color: #f87171;
            }


            .groq-success {

                color: #4ade80;
            }


            .groq-loading {

                color: #facc15;
            }


            #groq-results {

                margin-top: 12px;

                display: flex;

                flex-direction: column;

                gap: 6px;
            }


            .groq-result {

                display: flex;

                align-items: center;

                gap: 8px;

                padding:
                    9px 10px;

                background:
                    #27272a;

                border-radius: 6px;
            }


            .groq-result-content {

                flex: 1;

                min-width: 0;
            }


            .groq-category {

                color:
                    #a1a1aa;

                font-size:
                    12px;

                display: block;
            }


            .groq-answer {

                color:
                    #fff;

                font-weight:
                    bold;

                display: block;

                margin-top: 2px;

                word-break: break-word;
            }


            .groq-reroll {

                flex-shrink: 0;

                width: 30px;

                height: 30px;

                border: none;

                border-radius: 6px;

                background: #3f3f46;

                color: #fff;

                font-size: 18px;

                cursor: pointer;

                display: flex;

                align-items: center;

                justify-content: center;

                transition:
                    background 0.15s,
                    transform 0.15s;
            }


            .groq-reroll:hover {

                background:
                    #ea580c;

                transform:
                    rotate(45deg);
            }


            .groq-reroll:disabled {

                background:
                    #52525b;

                cursor:
                    not-allowed;

                transform:
                    none;

                opacity:
                    0.7;
            }


            .groq-reroll.loading {

                animation:
                    groq-spin 0.8s linear infinite;
            }


            @keyframes groq-spin {

                from {
                    transform: rotate(0deg);
                }

                to {
                    transform: rotate(360deg);
                }

            }

        `;


        document.head.appendChild(
            style
        );



        // ========================================================
        // MINIMIEREN
        // ========================================================

        const minimizeButton =
            document.getElementById(
                "groq-minimize"
            );


        const content =
            container.querySelector(
                ".groq-content"
            );


        minimizeButton.addEventListener(
            "click",
            () => {

                if (
                    content.style.display ===
                    "none"
                ) {

                    content.style.display =
                        "block";

                    minimizeButton.textContent =
                        "−";

                } else {

                    content.style.display =
                        "none";

                    minimizeButton.textContent =
                        "+";
                }
            }
        );



        // ========================================================
        // GENERATE BUTTON
        // ========================================================

        document
            .getElementById(
                "groq-generate"
            )
            .addEventListener(
                "click",
                generateAnswers
            );
    }



    // ============================================================
    // EIN ERGEBNIS ERSTELLEN
    // ============================================================

    function createResultElement(
        category,
        answer,
        letter,
        apiKey
    ) {

        const result =
            document.createElement(
                "div"
            );

        result.className =
            "groq-result";


        result.dataset.category =
            category;

        result.dataset.answer =
            answer;


        result.innerHTML = `

            <div class="groq-result-content">

                <span class="groq-category">
                    ${escapeHtml(category)}
                </span>

                <span class="groq-answer">
                    ${escapeHtml(answer)}
                </span>

            </div>

            <button
                class="groq-reroll"
                title="Neue Antwort generieren"
                aria-label="Neue Antwort generieren"
            >
                ↻
            </button>
        `;


        const rerollButton =
            result.querySelector(
                ".groq-reroll"
            );


        rerollButton.addEventListener(
            "click",
            async () => {

                await handleReroll(
                    result,
                    category,
                    letter,
                    apiKey
                );
            }
        );


        return result;
    }



    // ============================================================
    // REROLL
    // ============================================================

    async function handleReroll(
        resultElement,
        category,
        letter,
        apiKey
    ) {

        const button =
            resultElement.querySelector(
                ".groq-reroll"
            );


        const answerElement =
            resultElement.querySelector(
                ".groq-answer"
            );


        const previousAnswer =
            resultElement.dataset.answer;


        if (!previousAnswer) {
            return;
        }


        button.disabled =
            true;

        button.classList.add(
            "loading"
        );

        button.textContent =
            "↻";


        answerElement.textContent =
            "Generiere...";


        try {

            const result =
                await rerollAnswer(
                    category,
                    letter,
                    previousAnswer,
                    apiKey
                );


            const newAnswer =
                result.answer.trim();


            // ----------------------------------------------------
            // Zusätzliche Prüfung
            // ----------------------------------------------------

            if (
                newAnswer.toLowerCase() ===
                previousAnswer.trim().toLowerCase()
            ) {

                throw new Error(
                    "⚠️ Die neue Antwort ist identisch."
                );
            }


            // ----------------------------------------------------
            // Neue Antwort anzeigen
            // ----------------------------------------------------

            answerElement.textContent =
                newAnswer;


            resultElement.dataset.answer =
                newAnswer;


        } catch (error) {

            console.error(
                "Groq Reroll:",
                error
            );


            answerElement.textContent =
                previousAnswer;


            const status =
                document.getElementById(
                    "groq-status"
                );


            status.textContent =
                error.message ||
                "❌ Reroll fehlgeschlagen";

            status.className =
                "groq-error";


        } finally {

            button.disabled =
                false;

            button.classList.remove(
                "loading"
            );

            button.textContent =
                "↻";
        }
    }



    // ============================================================
    // ANTWORTEN GENERIEREN
    // ============================================================

    async function generateAnswers() {

        const cheat =
            new CheatJs();


        const apiKey =
            document
                .getElementById(
                    "groq-api-key"
                )
                .value
                .trim();


        const button =
            document.getElementById(
                "groq-generate"
            );


        const status =
            document.getElementById(
                "groq-status"
            );


        const results =
            document.getElementById(
                "groq-results"
            );


        const letterElement =
            document.getElementById(
                "groq-letter"
            );


        const countElement =
            document.getElementById(
                "groq-category-count"
            );


        results.innerHTML =
            "";

        status.textContent =
            "";

        status.className =
            "";


        // --------------------------------------------------------
        // API-Key prüfen
        // --------------------------------------------------------

        if (!apiKey) {

            status.textContent =
                "🔑 Bitte API-Key eingeben.";

            status.className =
                "groq-error";

            return;
        }


        // --------------------------------------------------------
        // Website auslesen
        // --------------------------------------------------------

        const words =
            cheat.getWords();


        const letter =
            cheat.getLetter();


        letterElement.textContent =
            letter || "-";


        countElement.textContent =
            words.length;


        // --------------------------------------------------------
        // Buchstabe prüfen
        // --------------------------------------------------------

        if (!letter) {

            status.textContent =
                "🔤 Kein Buchstabe gefunden.";

            status.className =
                "groq-error";

            return;
        }


        // --------------------------------------------------------
        // Kategorien prüfen
        // --------------------------------------------------------

        if (words.length === 0) {

            status.textContent =
                "📋 Keine Kategorien gefunden.";

            status.className =
                "groq-error";

            return;
        }


        // --------------------------------------------------------
        // Loading
        // --------------------------------------------------------

        button.disabled =
            true;

        button.textContent =
            "Generating...";


        status.textContent =
            `⏳ Generiere ${words.length} Antworten für "${letter}"...`;

        status.className =
            "groq-loading";


        // ========================================================
        // GROQ ANFRAGE
        // ========================================================

        try {

            const answers =
                await askGroq(
                    words,
                    letter,
                    apiKey
                );


            // ----------------------------------------------------
            // Antworten anzeigen
            // ----------------------------------------------------

            for (
                const item of answers
            ) {

                if (
                    !item ||
                    !item.category ||
                    !item.answer
                ) {
                    continue;
                }


                const result =
                    createResultElement(
                        item.category,
                        item.answer,
                        letter,
                        apiKey
                    );


                results.appendChild(
                    result
                );
            }


            // ----------------------------------------------------
            // Keine Antworten
            // ----------------------------------------------------

            if (
                results.children.length === 0
            ) {

                throw new Error(
                    "⚠️ Keine Antworten erhalten"
                );
            }


            // ----------------------------------------------------
            // Erfolg
            // ----------------------------------------------------

            status.textContent =
                `✓ ${results.children.length} Antworten generiert.`;

            status.className =
                "groq-success";


        } catch (error) {

            console.error(
                "Groq:",
                error
            );


            status.textContent =
                error.message ||
                "❌ Unbekannter Fehler";

            status.className =
                "groq-error";

        } finally {

            button.disabled =
                false;

            button.textContent =
                "Generate Answers";
        }
    }



    // ============================================================
    // UI STARTEN
    // ============================================================

    createUI();

})();
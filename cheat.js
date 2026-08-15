(async () => {
    "use strict";

    // ============================================================
    // KONFIGURATION
    // ============================================================

    const GROQ_URL =
        "https://api.groq.com/openai/v1/chat/completions";

    const GROQ_MODEL =
        "openai/gpt-oss-120b";

    const REQUEST_TIMEOUT =
        30000;

    const MAX_REROLL_ATTEMPTS =
        3;


    // ============================================================
    // NORMALISIERUNG
    // ============================================================

    function normalize(value) {
        return String(value ?? "")
            .trim()
            .toLocaleLowerCase("de-DE");
    }


    function normalizeLetter(value) {
        return String(value ?? "")
            .trim()
            .toLocaleUpperCase("de-DE");
    }


    function startsWithLetter(
        answer,
        letter
    ) {
        return normalizeLetter(answer)
            .startsWith(
                normalizeLetter(letter)
            );
    }


    function isDuplicate(
        answer,
        answers
    ) {
        const target =
            normalize(answer);

        return answers.some(
            oldAnswer =>
                normalize(oldAnswer) ===
                target
        );
    }


    function unique(values) {
        const result = [];
        const seen = new Set();

        for (const value of values) {

            const key =
                normalize(value);

            if (
                !key ||
                seen.has(key)
            ) {
                continue;
            }

            seen.add(key);
            result.push(value);
        }

        return result;
    }


    // ============================================================
    // JSON AUS TEXT EXTRAHIEREN
    // ============================================================

    function extractJson(text) {

        if (
            typeof text !== "string"
        ) {
            throw new Error(
                "⚠️ Keine Textantwort erhalten."
            );
        }


        let cleaned =
            text.trim();


        // Markdown-Codeblock entfernen

        cleaned =
            cleaned.replace(
                /^```(?:json)?\s*/iu,
                ""
            );


        cleaned =
            cleaned.replace(
                /\s*```$/u,
                ""
            );


        cleaned =
            cleaned.trim();


        // ========================================================
        // DIREKT VERSUCHEN
        // ========================================================

        try {
            return JSON.parse(
                cleaned
            );
        } catch {
            // Weiter mit Extraktion
        }


        // ========================================================
        // JSON OBJEKT AUS TEXT HOLEN
        // ========================================================

        const first =
            cleaned.indexOf("{");

        const last =
            cleaned.lastIndexOf("}");


        if (
            first === -1 ||
            last === -1 ||
            last <= first
        ) {
            throw new Error(
                "⚠️ Groq hat kein JSON-Objekt geliefert."
            );
        }


        const jsonText =
            cleaned.slice(
                first,
                last + 1
            );


        try {

            return JSON.parse(
                jsonText
            );

        } catch (error) {

            console.error(
                "Ungültiger JSON-Text:",
                jsonText
            );

            throw new Error(
                "⚠️ Groq-Antwort konnte nicht als JSON verarbeitet werden."
            );
        }
    }


    // ============================================================
    // TIMEOUT FETCH
    // ============================================================

    async function fetchWithTimeout(
        url,
        options,
        timeout =
            REQUEST_TIMEOUT
    ) {
        const controller =
            new AbortController();


        const timer =
            setTimeout(
                () =>
                    controller.abort(),
                timeout
            );


        try {

            return await fetch(
                url,
                {
                    ...options,
                    signal:
                        controller.signal
                }
            );

        } catch (error) {

            if (
                error?.name ===
                "AbortError"
            ) {
                const timeoutError =
                    new Error(
                        "⏱️ Groq-Anfrage abgelaufen."
                    );

                timeoutError.type =
                    "TIMEOUT";

                throw timeoutError;
            }


            const networkError =
                new Error(
                    "🌐 Netzwerkfehler bei Groq."
                );

            networkError.type =
                "NETWORK_ERROR";

            networkError.original =
                error;

            throw networkError;

        } finally {

            clearTimeout(
                timer
            );
        }
    }


    // ============================================================
    // GROQ ERROR
    // ============================================================

    function createGroqError(
        response,
        data
    ) {
        const status =
            response.status;


        const groqMessage =
            data?.error?.message ||
            data?.message ||
            null;


        const failedGeneration =
            data?.error?.failed_generation ||
            null;


        let message;
        let type;


        switch (status) {

            case 400:
                message =
                    "⚙️ Ungültige Anfrage";
                type =
                    "BAD_REQUEST";
                break;

            case 401:
                message =
                    "🔑 Groq API-Key ungültig.";
                type =
                    "INVALID_API_KEY";
                break;

            case 403:
                message =
                    "🚫 Zugriff verweigert.";
                type =
                    "FORBIDDEN";
                break;

            case 404:
                message =
                    "🔍 Modell oder API-Endpunkt nicht gefunden.";
                type =
                    "NOT_FOUND";
                break;

            case 408:
                message =
                    "⏱️ Anfrage abgelaufen.";
                type =
                    "TIMEOUT";
                break;

            case 413:
                message =
                    "📦 Anfrage zu groß.";
                type =
                    "PAYLOAD_TOO_LARGE";
                break;

            case 429:
                message =
                    "⏳ Rate-Limit erreicht.";
                type =
                    "RATE_LIMIT";
                break;

            case 500:
                message =
                    "🔥 Groq-Serverfehler.";
                type =
                    "SERVER_ERROR";
                break;

            case 502:
                message =
                    "🔥 Groq nicht erreichbar.";
                type =
                    "BAD_GATEWAY";
                break;

            case 503:
                message =
                    "🔧 Groq momentan nicht verfügbar.";
                type =
                    "SERVICE_UNAVAILABLE";
                break;

            case 504:
                message =
                    "⏱️ Groq-Gateway-Timeout.";
                type =
                    "GATEWAY_TIMEOUT";
                break;

            default:
                message =
                    `❌ API-Fehler (${status})`;
                type =
                    "UNKNOWN_ERROR";
        }


        if (groqMessage) {
            message +=
                `\n\nGroq: ${groqMessage}`;
        }


        if (failedGeneration) {
            console.error(
                "Groq failed_generation:",
                failedGeneration
            );
        }


        const error =
            new Error(message);


        error.type =
            type;

        error.status =
            status;

        error.details =
            data;


        throw error;
    }


    // ============================================================
    // GROQ REQUEST
    // ============================================================

    async function groqRequest(
        apiKey,
        messages,
        temperature = 0.2
    ) {
        if (!apiKey) {
            throw new Error(
                "🔑 Bitte Groq API-Key eingeben."
            );
        }


        const response =
            await fetchWithTimeout(
                GROQ_URL,
                {
                    method: "POST",

                    headers: {
                        "Content-Type":
                            "application/json",

                        "Authorization":
                            `Bearer ${apiKey}`
                    },

                    body:
                        JSON.stringify({

                            model:
                                GROQ_MODEL,

                            messages,

                            temperature
                        })
                }
            );


        let data;


        try {

            data =
                await response.json();

        } catch {

            throw new Error(
                "⚠️ Ungültige Serverantwort von Groq."
            );
        }


        if (!response.ok) {

            console.error(
                "Groq API Error:",
                data
            );

            createGroqError(
                response,
                data
            );
        }


        const content =
            data?.choices?.[0]?.message?.content;


        if (
            typeof content !==
                "string" ||
            !content.trim()
        ) {

            console.error(
                "Unerwartete Groq-Antwort:",
                data
            );

            throw new Error(
                "⚠️ Groq hat keine Antwort geliefert."
            );
        }


        return content;
    }


    // ============================================================
    // ALLE ANTWORTEN
    // ============================================================

    async function askGroq(
        categories,
        letter,
        apiKey
    ) {

        const systemPrompt = `
Du bist ein Assistent für das deutsche Wortspiel Stadt-Land-Fluss.

Deine Aufgabe ist es, für JEDE Kategorie genau eine Antwort zu finden.

Buchstabe:
${letter}

REGELN:

1. Jede Kategorie genau einmal beantworten.
2. Kategorien exakt übernehmen.
3. Jede Antwort muss mit "${letter}" beginnen.
4. Echte deutsche Begriffe verwenden.
5. Möglichst bekannte und gewöhnliche Begriffe verwenden.
6. Bei Städten, Flüssen und Orten möglichst bekannte deutsche Beispiele verwenden.
7. Keine Erklärungen.
8. Keine zusätzlichen Kategorien.
9. Keine zusätzlichen Antworten.
10. Keine Duplikate.

WICHTIG:

Antworte ausschließlich mit diesem JSON-Format:

{
  "answers": [
    {
      "category": "Kategorie",
      "answer": "Antwort"
    }
  ]
}

Kein Markdown.
Keine Codeblöcke.
Kein Text vor oder nach dem JSON.
`;


        const userPrompt = `
Kategorien:

${JSON.stringify(
    categories,
    null,
    2
)}

Die Anzahl der Objekte in "answers" MUSS exakt ${categories.length} betragen.
`;


        const content =
            await groqRequest(
                apiKey,

                [
                    {
                        role:
                            "system",

                        content:
                            systemPrompt
                    },

                    {
                        role:
                            "user",

                        content:
                            userPrompt
                    }
                ],

                0.2
            );


        console.log(
            "Groq Raw Response:",
            content
        );


        const result =
            extractJson(
                content
            );


        if (
            !result ||
            !Array.isArray(
                result.answers
            )
        ) {

            console.error(
                "Groq Result:",
                result
            );

            throw new Error(
                "⚠️ Groq hat kein gültiges answers-Array geliefert."
            );
        }


        return validateAnswers(
            result.answers,
            categories,
            letter
        );
    }


    // ============================================================
    // ANTWORTEN VALIDIEREN
    // ============================================================

    function validateAnswers(
        answers,
        categories,
        letter
    ) {
        const expected =
            new Map();


        for (
            const category of categories
        ) {

            expected.set(
                normalize(category),
                category
            );
        }


        const received =
            new Set();


        const usedAnswers =
            new Set();


        const valid =
            [];


        for (
            const item of answers
        ) {

            if (
                !item ||
                typeof item.category !==
                    "string" ||
                typeof item.answer !==
                    "string"
            ) {
                continue;
            }


            const category =
                item.category.trim();


            const answer =
                item.answer.trim();


            const categoryKey =
                normalize(category);


            const answerKey =
                normalize(answer);


            // Unbekannte Kategorie

            if (
                !expected.has(
                    categoryKey
                )
            ) {
                console.warn(
                    "Unbekannte Kategorie:",
                    category
                );

                continue;
            }


            // Kategorie doppelt

            if (
                received.has(
                    categoryKey
                )
            ) {
                continue;
            }


            // Leere Antwort

            if (!answer) {
                continue;
            }


            // Falscher Buchstabe

            if (
                !startsWithLetter(
                    answer,
                    letter
                )
            ) {

                console.warn(
                    "Falscher Buchstabe:",
                    {
                        category,
                        answer,
                        letter
                    }
                );

                continue;
            }


            // Antwort doppelt

            if (
                usedAnswers.has(
                    answerKey
                )
            ) {
                continue;
            }


            received.add(
                categoryKey
            );


            usedAnswers.add(
                answerKey
            );


            valid.push({

                category:
                    expected.get(
                        categoryKey
                    ),

                answer
            });
        }


        // ========================================================
        // FEHLENDE KATEGORIEN
        // ========================================================

        const missing =
            categories.filter(
                category =>
                    !received.has(
                        normalize(category)
                    )
            );


        if (
            missing.length
        ) {

            console.error(
                "Fehlende Kategorien:",
                missing
            );


            throw new Error(
                "⚠️ Nicht alle Kategorien konnten beantwortet werden.\n\n" +
                "Fehlend:\n" +
                missing.join("\n")
            );
        }


        return valid;
    }


    // ============================================================
    // REROLL
    // ============================================================

    async function rerollAnswer(
        category,
        letter,
        previousAnswers,
        apiKey
    ) {

        const history =
            unique(
                previousAnswers
            );


        const systemPrompt = `
Du spielst Stadt-Land-Fluss.

Finde EINE neue Antwort für diese Kategorie:

${category}

Buchstabe:

${letter}

REGELN:

- Kategorie exakt übernehmen.
- Antwort muss mit "${letter}" beginnen.
- Echter deutscher Begriff.
- Möglichst bekannt und gewöhnlich.
- Nicht bereits verwendet.
- Keine Erklärung.
- Kein Markdown.
- Kein Text außerhalb des JSON.

Antworte exakt:

{
  "category": "${category}",
  "answer": "Neue Antwort"
}
`;


        const userPrompt = `
Bereits verwendete Antworten:

${JSON.stringify(
    history,
    null,
    2
)}

Finde eine andere Antwort.
`;


        const content =
            await groqRequest(
                apiKey,

                [
                    {
                        role:
                            "system",

                        content:
                            systemPrompt
                    },

                    {
                        role:
                            "user",

                        content:
                            userPrompt
                    }
                ],

                0.8
            );


        console.log(
            "Groq Reroll Raw Response:",
            content
        );


        const result =
            extractJson(
                content
            );


        if (
            !result ||
            typeof result.category !==
                "string" ||
            typeof result.answer !==
                "string"
        ) {

            throw new Error(
                "⚠️ Ungültige Reroll-Antwort."
            );
        }


        const returnedCategory =
            result.category.trim();


        const answer =
            result.answer.trim();


        // Kategorie

        if (
            normalize(
                returnedCategory
            ) !==
            normalize(category)
        ) {

            throw new Error(
                "⚠️ Groq hat die Kategorie verändert."
            );
        }


        // Buchstabe

        if (
            !startsWithLetter(
                answer,
                letter
            )
        ) {

            throw new Error(
                `⚠️ "${answer}" beginnt nicht mit "${letter}".`
            );
        }


        // Duplikat

        if (
            isDuplicate(
                answer,
                history
            )
        ) {

            throw new Error(
                `⚠️ "${answer}" wurde bereits verwendet.`
            );
        }


        return {
            category,
            answer
        };
    }


    // ============================================================
    // WEBSITE AUSLESEN
    // ============================================================

    class CheatJs {

        getWords() {

            const selectors = [
                ".input-group-text span",
                ".input-group-text"
            ];


            let elements = [];


            for (
                const selector of selectors
            ) {

                elements =
                    [
                        ...document.querySelectorAll(
                            selector
                        )
                    ];


                if (
                    elements.length
                ) {
                    break;
                }
            }


            return unique(
                elements
                    .map(
                        element =>
                            element.textContent
                                .trim()
                    )
                    .filter(Boolean)
            );
        }


        getLetter() {

            const badges =
                document.querySelectorAll(
                    "span.badge"
                );


            for (
                const badge of badges
            ) {

                const text =
                    badge.textContent
                        .replace(
                            /\s+/g,
                            " "
                        )
                        .trim();


                const match =
                    text.match(
                        /Buchstabe\s*:\s*\*?\s*([A-ZÄÖÜ])/iu
                    );


                if (match) {

                    return normalizeLetter(
                        match[1]
                    );
                }
            }


            const bodyText =
                document.body.innerText
                    .replace(
                        /\s+/g,
                        " "
                    );


            const match =
                bodyText.match(
                    /Buchstabe\s*:\s*\*?\s*([A-ZÄÖÜ])/iu
                );


            return match
                ? normalizeLetter(
                    match[1]
                )
                : null;
        }
    }


    // ============================================================
    // RESULT ERSTELLEN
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


        result.dataset.history =
            JSON.stringify([
                answer
            ]);


        const content =
            document.createElement(
                "div"
            );


        content.className =
            "groq-result-content";


        const categoryElement =
            document.createElement(
                "span"
            );


        categoryElement.className =
            "groq-category";


        categoryElement.textContent =
            category;


        const answerElement =
            document.createElement(
                "span"
            );


        answerElement.className =
            "groq-answer";


        answerElement.textContent =
            answer;


        content.appendChild(
            categoryElement
        );


        content.appendChild(
            answerElement
        );


        const button =
            document.createElement(
                "button"
            );


        button.className =
            "groq-reroll";


        button.type =
            "button";


        button.title =
            "Neue Antwort generieren";


        button.setAttribute(
            "aria-label",
            "Neue Antwort generieren"
        );


        button.textContent =
            "↻";


        result.appendChild(
            content
        );


        result.appendChild(
            button
        );


        button.addEventListener(
            "click",
            () =>
                handleReroll(
                    result,
                    category,
                    letter,
                    apiKey
                )
        );


        return result;
    }


    // ============================================================
    // REROLL HANDLER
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


        if (
            !button ||
            !answerElement ||
            button.disabled
        ) {
            return;
        }


        const previousAnswer =
            resultElement.dataset.answer;


        let history;


        try {

            history =
                JSON.parse(
                    resultElement.dataset.history ||
                    "[]"
                );

        } catch {

            history = [];
        }


        history =
            unique([
                ...history,
                previousAnswer
            ]);


        button.disabled =
            true;


        button.classList.add(
            "loading"
        );


        answerElement.textContent =
            "Generiere...";


        setStatus(
            `⏳ Neue Antwort für "${category}"...`,
            "groq-loading"
        );


        let newResult =
            null;


        let lastError =
            null;


        try {

            for (
                let attempt = 1;
                attempt <=
                    MAX_REROLL_ATTEMPTS;
                attempt++
            ) {

                try {

                    newResult =
                        await rerollAnswer(
                            category,
                            letter,
                            history,
                            apiKey
                        );


                    break;

                } catch (error) {

                    lastError =
                        error;

                    console.warn(
                        `Reroll Versuch ${attempt}:`,
                        error
                    );
                }
            }


            if (!newResult) {

                throw (
                    lastError ||
                    new Error(
                        "⚠️ Keine neue Antwort gefunden."
                    )
                );
            }


            const newAnswer =
                newResult.answer.trim();


            history.push(
                newAnswer
            );


            history =
                unique(history);


            resultElement.dataset.answer =
                newAnswer;


            resultElement.dataset.history =
                JSON.stringify(
                    history
                );


            answerElement.textContent =
                newAnswer;


            setStatus(
                `✓ Neue Antwort: ${newAnswer}`,
                "groq-success"
            );


        } catch (error) {

            console.error(
                "Groq Reroll:",
                error
            );


            answerElement.textContent =
                previousAnswer;


            setStatus(
                error.message ||
                "❌ Reroll fehlgeschlagen.",
                "groq-error"
            );


        } finally {

            button.disabled =
                false;


            button.classList.remove(
                "loading"
            );
        }
    }


    // ============================================================
    // STATUS
    // ============================================================

    function setStatus(
        message,
        className = ""
    ) {

        const status =
            document.getElementById(
                "groq-status"
            );


        if (!status) {
            return;
        }


        status.textContent =
            message;


        status.className =
            className;
    }


    // ============================================================
    // UI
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
                    StadtLandFluss.cool – Groq
                </span>

                <button
                    id="groq-minimize"
                    type="button"
                >
                    −
                </button>

            </div>

            <div class="groq-content">

                <label
                    for="groq-api-key"
                >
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
                    type="button"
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


        addStyles();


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

                const hidden =
                    content.style.display ===
                    "none";


                content.style.display =
                    hidden
                        ? "block"
                        : "none";


                minimizeButton.textContent =
                    hidden
                        ? "−"
                        : "+";
            }
        );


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
    // GENERATE
    // ============================================================

    let generating =
        false;


    async function generateAnswers() {

        if (generating) {
            return;
        }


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


        results.replaceChildren();


        setStatus("");


        if (!apiKey) {

            setStatus(
                "🔑 Bitte API-Key eingeben.",
                "groq-error"
            );

            return;
        }


        const categories =
            cheat.getWords();


        const letter =
            cheat.getLetter();


        letterElement.textContent =
            letter || "-";


        countElement.textContent =
            categories.length;


        if (!letter) {

            setStatus(
                "🔤 Kein Buchstabe gefunden.",
                "groq-error"
            );

            return;
        }


        if (!categories.length) {

            setStatus(
                "📋 Keine Kategorien gefunden.",
                "groq-error"
            );

            return;
        }


        generating =
            true;


        button.disabled =
            true;


        button.textContent =
            "Generating...";


        setStatus(
            `⏳ Generiere ${categories.length} Antworten für "${letter}"...`,
            "groq-loading"
        );


        try {

            const answers =
                await askGroq(
                    categories,
                    letter,
                    apiKey
                );


            const fragment =
                document.createDocumentFragment();


            for (
                const item of answers
            ) {

                fragment.appendChild(
                    createResultElement(
                        item.category,
                        item.answer,
                        letter,
                        apiKey
                    )
                );
            }


            results.appendChild(
                fragment
            );


            setStatus(
                `✓ ${answers.length} Antworten generiert.`,
                "groq-success"
            );


        } catch (error) {

            console.error(
                "Groq:",
                error
            );


            setStatus(
                error.message ||
                "❌ Unbekannter Fehler.",
                "groq-error"
            );


        } finally {

            generating =
                false;


            button.disabled =
                false;


            button.textContent =
                "Generate Answers";
        }
    }


    // ============================================================
    // CSS
    // ============================================================

    function addStyles() {

        if (
            document.getElementById(
                "groq-cheat-style"
            )
        ) {
            return;
        }


        const style =
            document.createElement(
                "style"
            );


        style.id =
            "groq-cheat-style";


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
                    rgba(0, 0, 0, .4);
                z-index: 999999;
                font-family:
                    Arial,
                    sans-serif;
                font-size: 14px;
                overflow: hidden;
            }

            .groq-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                padding: 12px 15px;
                background: #27272a;
                font-weight: bold;
                font-size: 15px;
            }

            #groq-minimize {
                border: none;
                background: transparent;
                color: white;
                font-size: 20px;
                cursor: pointer;
                padding: 0 5px;
            }

            .groq-content {
                padding: 15px;
                max-height:
                    calc(100vh - 80px);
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
                border: 1px solid #52525b;
                background: #09090b;
                color: white;
                outline: none;
                margin-bottom: 6px;
            }

            #groq-api-key:focus {
                border-color: #f97316;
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
                justify-content: space-between;
                margin-bottom: 12px;
                padding: 10px;
                background: #27272a;
                border-radius: 7px;
            }

            .groq-label {
                color: #a1a1aa;
            }

            #groq-letter,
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
                padding: 9px 10px;
                background: #27272a;
                border-radius: 6px;
            }

            .groq-result-content {
                flex: 1;
                min-width: 0;
            }

            .groq-category {
                color: #a1a1aa;
                font-size: 12px;
                display: block;
            }

            .groq-answer {
                color: #fff;
                font-weight: bold;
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
                    background .15s,
                    transform .15s;
            }

            .groq-reroll:hover {
                background: #ea580c;
                transform: rotate(45deg);
            }

            .groq-reroll:disabled {
                background: #52525b;
                cursor: not-allowed;
                transform: none;
                opacity: .7;
            }

            .groq-reroll.loading {
                animation:
                    groq-spin
                    .8s
                    linear
                    infinite;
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
    }


    // ============================================================
    // START
    // ============================================================

    function start() {

        if (
            document.body
        ) {

            createUI();

        } else {

            window.addEventListener(
                "DOMContentLoaded",
                createUI,
                {
                    once: true
                }
            );
        }
    }


    start();

})();
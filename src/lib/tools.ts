import { z } from "zod";
import { tool, generateText } from "ai";
import { openai } from "@ai-sdk/openai";
import { Valyu } from "valyu-js";
import { track } from "@vercel/analytics/server";
import { Daytona } from '@daytonaio/sdk';
import * as db from '@/lib/db';
import { randomUUID } from 'crypto';

// Valyu OAuth Proxy URL (on Valyu Platform)
const VALYU_OAUTH_PROXY_URL = process.env.VALYU_OAUTH_PROXY_URL ||
  `${process.env.VALYU_APP_URL || process.env.NEXT_PUBLIC_VALYU_APP_URL || 'https://platform.valyu.ai'}/api/oauth/proxy`;

/**
 * Call Valyu API via OAuth proxy (uses user's org API key)
 * Falls back to direct API call if no token provided
 */
async function callValyuApi(
  path: string,
  body: Record<string, unknown>,
  valyuAccessToken?: string
): Promise<any> {
  if (valyuAccessToken) {
    // Use OAuth proxy - charges to user's org credits
    console.log(`[Valyu Proxy] Calling ${path} via OAuth proxy`);
    const response = await fetch(VALYU_OAUTH_PROXY_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${valyuAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        path,
        method: 'POST',
        body,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Valyu Proxy] Error ${response.status}:`, errorText);
      throw new Error(`Valyu proxy error: ${response.status} - ${errorText}`);
    }

    return response.json();
  } else {
    // Fall back to direct API call with server API key
    const apiKey = process.env.VALYU_API_KEY;
    if (!apiKey) {
      throw new Error('No Valyu API key configured');
    }

    console.log(`[Valyu Direct] Calling ${path} with server API key`);
    const valyu = new Valyu(apiKey, "https://api.valyu.ai/v1");

    // Map path to SDK method. The SDK's SearchOptions uses camelCase
    // (maxNumResults / includedSources); patentSearch sends snake_case in the
    // proxy body, so read both casings or the source restriction silently
    // no-ops on the server-key path.
    if (path === '/v1/search' || path === '/v1/deepsearch') {
      const startDate = (body.startDate ?? body.start_date) as string | undefined;
      const endDate = (body.endDate ?? body.end_date) as string | undefined;
      return valyu.search(body.query as string, {
        maxNumResults: (body.maxNumResults ?? body.max_num_results) as number,
        includedSources: (body.includedSources ?? body.included_sources) as string[],
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
      });
    }

    // Generic fetch for other paths
    const response = await fetch(`https://api.valyu.ai${path}`, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    return response.json();
  }
}

export const healthcareTools = {
  // Chart Creation Tool - Create interactive charts for patent analytics and visualization
  createChart: tool({
    description: `Create interactive charts for patent analytics, competitive intelligence, and technology landscape visualization.

    CHART TYPES:
    1. "line" - Time series trends (patent filings over time, citation trends, technology evolution)
    2. "bar" - Categorical comparisons (top assignees, inventor productivity, classification breakdown)
    3. "area" - Cumulative data (patent portfolio growth, market share evolution)
    4. "scatter" - Positioning maps (technology landscapes, patent strength vs market size)
    5. "quadrant" - 2x2 matrices (patent strength vs commercial value, FTO risk assessment)

    TIME SERIES CHARTS (line, bar, area):
    {
      "title": "Google vs Microsoft AI Patent Filings 2020-2024",
      "type": "line",
      "xAxisLabel": "Year",
      "yAxisLabel": "Number of Patents Filed",
      "dataSeries": [
        {
          "name": "Google",
          "data": [
            {"x": "2020", "y": 245},
            {"x": "2021", "y": 312},
            {"x": "2022", "y": 398},
            {"x": "2023", "y": 456},
            {"x": "2024", "y": 521}
          ]
        },
        {
          "name": "Microsoft",
          "data": [
            {"x": "2020", "y": 198},
            {"x": "2021", "y": 267},
            {"x": "2022", "y": 334},
            {"x": "2023", "y": 401},
            {"x": "2024", "y": 467}
          ]
        }
      ]
    }

    SCATTER/BUBBLE CHARTS (for positioning, correlation):
    Each SERIES represents a CATEGORY (for color coding).
    Each DATA POINT represents an individual entity with x, y, size, and label.
    {
      "title": "Battery Technology Patents: Innovation vs Market Impact",
      "type": "scatter",
      "xAxisLabel": "Citation Count (Innovation Impact)",
      "yAxisLabel": "Forward Citations (Market Relevance)",
      "dataSeries": [
        {
          "name": "Solid-State Batteries",
          "data": [
            {"x": 85, "y": 142, "size": 5000, "label": "US 11,234,567 (QuantumScape)"},
            {"x": 67, "y": 98, "size": 4500, "label": "US 11,123,456 (Samsung)"}
          ]
        },
        {
          "name": "Lithium-Ion",
          "data": [
            {"x": 124, "y": 203, "size": 8000, "label": "US 10,555,123 (Tesla)"}
          ]
        }
      ]
    }

    QUADRANT CHARTS (2x2 clinical matrix):
    Same as scatter, but with reference lines dividing chart into 4 quadrants.
    Use for: Risk stratification, treatment selection, drug prioritization.

    CRITICAL: ALL REQUIRED FIELDS MUST BE PROVIDED.`,
    inputSchema: z.object({
      title: z
        .string()
        .describe('Chart title (e.g., "Pembrolizumab vs Nivolumab Response Rates")'),
      type: z
        .enum(["line", "bar", "area", "scatter", "quadrant"])
        .describe(
          'Chart type: "line" (time series), "bar" (comparisons), "area" (cumulative), "scatter" (positioning/correlation), "quadrant" (2x2 matrix)'
        ),
      xAxisLabel: z
        .string()
        .describe('X-axis label (e.g., "Weeks", "Response Rate (%)", "Risk Score (1-10)")'),
      yAxisLabel: z
        .string()
        .describe(
          'Y-axis label (e.g., "Survival Probability", "Adverse Events (%)", "Efficacy Score (1-10)")'
        ),
      dataSeries: z
        .array(
          z.object({
            name: z
              .string()
              .describe(
                'Series name - For time series: drug/treatment name. For scatter/quadrant: category name for color coding (e.g., "Checkpoint Inhibitors", "Chemotherapy")'
              ),
            data: z
              .array(
                z.object({
                  x: z
                    .union([z.string(), z.number()])
                    .describe(
                      'X-axis value - Date/time string for time series, numeric value for scatter/quadrant'
                    ),
                  y: z
                    .number()
                    .describe(
                      "Y-axis numeric value - response rate, survival %, score, etc. REQUIRED for all chart types."
                    ),
                  size: z
                    .number()
                    .optional()
                    .describe(
                      'Bubble size for scatter/quadrant charts (e.g., patient count, trial size, market size). Larger = bigger bubble.'
                    ),
                  label: z
                    .string()
                    .optional()
                    .describe(
                      'Individual entity name for scatter/quadrant charts (e.g., "Pembrolizumab", "Patient Cohort A"). Displayed on/near bubble.'
                    ),
                })
              )
              .describe(
                "Array of data points. For time series: {x: date, y: value}. For scatter/quadrant: {x, y, size, label}."
              ),
          })
        )
        .describe(
          "REQUIRED: Array of data series. For scatter/quadrant: each series = category for color coding, each point = individual entity"
        ),
      description: z
        .string()
        .optional()
        .describe("Optional description explaining what the chart shows"),
    }),
    execute: async ({
      title,
      type,
      xAxisLabel,
      yAxisLabel,
      dataSeries,
      description,
    }, options) => {
      const userId = (options as any)?.experimental_context?.userId;
      const ownedSessionId = (options as any)?.experimental_context?.ownedSessionId;

      // Calculate metadata based on chart type
      let dateRange = null;
      if (type === 'scatter' || type === 'quadrant') {
        // For scatter/quadrant charts, show x and y axis ranges
        const allXValues = dataSeries.flatMap(s => s.data.map(d => Number(d.x)));
        const allYValues = dataSeries.flatMap(s => s.data.map(d => d.y ?? 0));
        if (allXValues.length > 0 && allYValues.length > 0) {
          dateRange = {
            start: `X: ${Math.min(...allXValues).toFixed(1)}-${Math.max(...allXValues).toFixed(1)}`,
            end: `Y: ${Math.min(...allYValues).toFixed(1)}-${Math.max(...allYValues).toFixed(1)}`,
          };
        }
      } else {
        // For time series charts, show date/label range
        if (dataSeries.length > 0 && dataSeries[0].data.length > 0) {
          dateRange = {
            start: dataSeries[0].data[0].x,
            end: dataSeries[0].data[dataSeries[0].data.length - 1].x,
          };
        }
      }

      await track('Chart Created', {
        chartType: type,
        title: title,
        seriesCount: dataSeries.length,
        totalDataPoints: dataSeries.reduce((sum, series) => sum + series.data.length, 0),
        hasDescription: !!description,
        hasScatterData: dataSeries.some(s => s.data.some(d => d.size || d.label)),
      });

      const chartData = {
        chartType: type,
        title,
        xAxisLabel,
        yAxisLabel,
        dataSeries,
        description,
        metadata: {
          totalSeries: dataSeries.length,
          totalDataPoints: dataSeries.reduce((sum, series) => sum + series.data.length, 0),
          dateRange,
        },
      };

      // Save chart to database
      let chartId: string | null = null;
      try {
        chartId = randomUUID();
        const insertData: any = {
          id: chartId,
          session_id: ownedSessionId ?? null,
          chart_data: chartData,
        };

        if (userId) {
          insertData.user_id = userId;
        } else {
          insertData.anonymous_id = 'anonymous';
        }

        await db.createChart(insertData);
      } catch (error) {
        console.error('[createChart] Error saving chart:', error);
        chartId = null;
      }

      return {
        ...chartData,
        chartId: chartId || undefined,
        imageUrl: chartId ? `/api/charts/${chartId}/image` : undefined,
      };
    },
  }),

  // CSV Creation Tool - Generate downloadable CSV files for patent data and analysis
  createCSV: tool({
    description: `Create downloadable CSV files for patent search results, competitive analysis, and portfolio reports.

    USE CASES:
    - Export patent search results (prior art, FTO analysis)
    - Create competitive comparison tables (patent portfolios, filing trends)
    - Generate technology landscape data (classification breakdown, assignee analysis)
    - Build citation analysis tables (forward/backward citations, impact metrics)
    - Create custom patent reports (portfolio valuation, litigation analysis, licensing targets)

    REFERENCING CSVs IN MARKDOWN:
    After creating a CSV, you MUST reference it in your markdown response to display it as an inline table.

    CRITICAL - Use this EXACT format:
    ![csv](csv:csvId)

    Where csvId is the ID returned in the tool response.

    Example:
    - Tool returns: { csvId: "abc-123-def-456", ... }
    - In your response: "Here is the data:\n\n![csv](csv:abc-123-def-456)\n\n"

    The CSV will automatically render as a formatted markdown table. Do NOT use link syntax [text](csv:id), ONLY use image syntax ![csv](csv:id).

    IMPORTANT GUIDELINES:
    - Use descriptive column headers
    - Include units in headers when applicable (e.g., "Concentration (mg/L)", "Response Rate (%)")
    - Format numbers appropriately (use consistent decimal places)
    - Add a title/description to explain the data
    - Organize data logically (chronological, by treatment group, or by significance)

    EXAMPLE - Patent Portfolio Comparison:
    {
      "title": "AI Patents - Top Tech Companies 2020-2024",
      "description": "Patent filing activity and portfolio strength metrics",
      "headers": ["Company", "Total Patents", "Avg Citations", "Grant Rate (%)", "Top CPC Class", "Portfolio Value Est."],
      "rows": [
        ["Google", "2,456", "18.7", "82", "G06N3/08", "$850M"],
        ["Microsoft", "2,103", "15.2", "79", "G06N5/00", "$720M"],
        ["IBM", "1,987", "22.3", "85", "G06N20/00", "$680M"],
        ["Amazon", "1,654", "14.8", "76", "G06N3/04", "$590M"]
      ]
    }

    EXAMPLE - Prior Art Search Results:
    {
      "title": "Prior Art Search - Transformer Neural Networks",
      "description": "Most relevant patents identified for patentability assessment",
      "headers": ["Patent Number", "Title", "Assignee", "Filing Date", "Relevance", "Status"],
      "rows": [
        ["US 11,234,567", "Attention-based sequence processing", "Google", "2019-03-15", "95%", "Active"],
        ["US 10,987,654", "Neural machine translation system", "Microsoft", "2018-11-22", "88%", "Active"],
        ["US 11,456,789", "Self-attention mechanism for NLP", "Meta", "2020-01-08", "82%", "Active"]
      ]
    }

    EXAMPLE - Technology Landscape Analysis:
    {
      "title": "CRISPR Gene Editing Patents - Filing Trends",
      "description": "Annual patent filings by top assignees (2018-2024)",
      "headers": ["Year", "Broad Institute", "UC Berkeley", "Editas Medicine", "CRISPR Therapeutics", "Total"],
      "rows": [
        ["2018", "42", "38", "27", "31", "138"],
        ["2019", "51", "45", "34", "39", "169"],
        ["2020", "68", "52", "41", "48", "209"],
        ["2021", "79", "61", "53", "57", "250"],
        ["2022", "87", "69", "62", "64", "282"],
        ["2023", "94", "74", "71", "73", "312"],
        ["2024", "103", "81", "79", "82", "345"]
      ]
    }

    The CSV will be rendered as an interactive table with download capability.`,
    inputSchema: z.object({
      title: z.string().describe("Title for the CSV file (will be used as filename)"),
      description: z.string().optional().describe("Optional description of the data"),
      headers: z.array(z.string()).describe("Column headers for the CSV"),
      rows: z.array(z.array(z.string())).describe("Data rows - each row is an array matching the headers"),
    }),
    execute: async ({ title, description, headers, rows }, options) => {
      const userId = (options as any)?.experimental_context?.userId;
      const ownedSessionId = (options as any)?.experimental_context?.ownedSessionId;

      try {
        // Validate that all rows have the same number of columns as headers
        const headerCount = headers.length;
        const invalidRows = rows.filter(row => row.length !== headerCount);

        if (invalidRows.length > 0) {
          return {
            error: true,
            message: `❌ **CSV Validation Error**: All rows must have ${headerCount} columns to match headers. Found ${invalidRows.length} invalid row(s). Please regenerate the CSV with matching column counts.`,
            title,
            headers,
            expectedColumns: headerCount,
            invalidRowCount: invalidRows.length,
          };
        }

        // Generate CSV content
        const csvContent = [
          headers.join(','),
          ...rows.map(row =>
            row.map(cell => {
              // Escape cells that contain commas, quotes, or newlines
              if (cell.includes(',') || cell.includes('"') || cell.includes('\n')) {
                return `"${cell.replace(/"/g, '""')}"`;
              }
              return cell;
            }).join(',')
          )
        ].join('\n');

        // Save CSV to database
        let csvId: string | null = null;
        try {
          csvId = randomUUID();

          const insertData: any = {
            id: csvId,
            session_id: ownedSessionId ?? null,
            title,
            description: description || undefined,
            headers,
            rows: rows,
          };

          if (userId) {
            insertData.user_id = userId;
          } else {
            insertData.anonymous_id = 'anonymous';
          }

          await db.createCSV(insertData);
        } catch (error) {
          console.error('[createCSV] Error saving CSV:', error);
          csvId = null;
        }

        // Track CSV creation
        await track('CSV Created', {
          title: title,
          rowCount: rows.length,
          columnCount: headers.length,
          hasDescription: !!description,
          savedToDb: !!csvId,
        });

        const result = {
          title,
          description,
          headers,
          rows,
          csvContent,
          rowCount: rows.length,
          columnCount: headers.length,
          csvId: csvId || undefined,
          csvUrl: csvId ? `/api/csvs/${csvId}` : undefined,
          _instructions: csvId
            ? `IMPORTANT: Include this EXACT line in your markdown response to display the table:\n\n![csv](csv:${csvId})\n\nDo not write [View Table] or any other text - use the image syntax above.`
            : undefined,
        };

        return result;
      } catch (error: any) {
        return {
          error: true,
          message: `❌ **CSV Creation Error**: ${error.message || 'Unknown error occurred'}`,
          title,
        };
      }
    },
  }),

  codeExecution: tool({
    description: `Execute Python code securely in a Daytona Sandbox for patent analytics, statistical analysis, and technology landscape visualization.

    CRITICAL: Always include print() statements to show results. Maximum 10,000 characters.

    USE CASES:
    - Patent filing trend analysis
    - Citation network metrics (centrality, PageRank)
    - Technology clustering and classification
    - Competitive portfolio comparison
    - Patent lifetime and expiration calculations
    - Statistical analysis of patent data

    Example for patent analytics:
    # Calculate patent portfolio strength score
    import statistics
    citation_counts = [15, 23, 8, 42, 19, 31, 12]
    avg_citations = statistics.mean(citation_counts)
    max_citations = max(citation_counts)
    portfolio_strength = (avg_citations * 0.7) + (max_citations * 0.3)
    print(f"Average citations per patent: {avg_citations:.1f}")
    print(f"Portfolio strength score: {portfolio_strength:.1f}")`,
    inputSchema: z.object({
      code: z.string().describe('Python code to execute - MUST include print() statements'),
      description: z.string().optional().describe('Brief description of the calculation'),
    }),
    execute: async ({ code, description }, options) => {
      const userId = (options as any)?.experimental_context?.userId;
      const sessionId = (options as any)?.experimental_context?.sessionId;
      const userTier = (options as any)?.experimental_context?.userTier;
      const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === 'development';

      const startTime = Date.now();

      try {
        if (code.length > 10000) {
          return '🚫 **Error**: Code too long. Please limit your code to 10,000 characters.';
        }

        const daytonaApiKey = process.env.DAYTONA_API_KEY;
        if (!daytonaApiKey) {
          return '❌ **Configuration Error**: Daytona API key is not configured.';
        }

        const daytona = new Daytona({
          apiKey: daytonaApiKey,
          serverUrl: process.env.DAYTONA_API_URL,
          target: (process.env.DAYTONA_TARGET as any) || undefined,
        });

        let sandbox: any | null = null;
        try {
          sandbox = await daytona.create({ language: 'python' });
          const execution = await sandbox.process.codeRun(code);
          const executionTime = Date.now() - startTime;

          await track('Python Code Executed', {
            success: execution.exitCode === 0,
            codeLength: code.length,
            executionTime: executionTime,
            hasDescription: !!description,
          });

          if (execution.exitCode !== 0) {
            return `❌ **Execution Error**: ${execution.result || 'Unknown error'}`;
          }

          return `🐍 **Python Code Execution**
${description ? `**Description**: ${description}\n` : ''}

\`\`\`python
${code}
\`\`\`

**Output:**
\`\`\`
${execution.result || '(No output produced)'}
\`\`\`

⏱️ **Execution Time**: ${executionTime}ms`;

        } finally {
          try {
            if (sandbox) {
              await sandbox.delete();
            }
          } catch (cleanupError) {
            console.error('[CodeExecution] Cleanup error:', cleanupError);
          }
        }
      } catch (error: any) {
        return `❌ **Error**: ${error.message || 'Unknown error occurred'}`;
      }
    },
  }),

  patentSearch: tool({
    description: `Search patent databases using Valyu's specialized, semantic patent search. Use this tool for ALL patent-related queries.

    IMPORTANT: Use simple, natural language queries. The search is extremely powerful and understands context, companies, technologies, and time periods without special syntax.

    EXAMPLE QUERIES (just use natural language!):
    - "Google AI patents 2024"
    - "Microsoft machine learning patents 2020-2024"
    - "Tesla battery technology patents"
    - "OpenAI transformer neural network patents"
    - "Patents similar to neural network classification"
    - "CRISPR gene editing patents"
    - "quantum computing patents filed by IBM"
    - "solid-state battery patents 2015-2024"
    - "drug delivery system patents"

    The search automatically understands:
    - Company names (Google, Microsoft, Tesla, etc.)
    - Technology areas (AI, ML, CRISPR, quantum, batteries, etc.)
    - Time periods (2024, 2020-2024, recent, last 5 years, etc.)
    - Patent types and status
    - Inventors and assignees
    - Technical concepts and classifications

    RESULTS INCLUDE:
    - Patent number, title, abstract
    - Assignee (owner: company/university/individual)
    - Inventors, filing date, grant date, priority date
    - Patent status (active, expired, pending, abandoned)
    - CPC/IPC classification codes
    - Full claims text
    - Citation data (forward and backward citations)`,
    inputSchema: z.object({
      query: z.string().describe('Natural language patent search query (e.g., "Google AI patents 2024", "Tesla battery patents 2020-2024")'),
      maxResults: z.number().min(1).max(10).optional().default(6).describe('Number of results (default: 6, max: 10). Keep this small - patent documents are large; request only what you need and use readFullPatent to drill into specific patents.'),
      jurisdiction: z.enum(['us', 'ep', 'all']).optional().default('all')
        .describe('Patent office to search: "us" (USPTO), "ep" (European Patent Office), or "all" (both, default). Use "us" for US-only prosecution/FTO, "ep" for European FTO, "all" for novelty and landscape searches.'),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional()
        .describe('Only return patents published on or after this date (YYYY-MM-DD). Derive this from the user\'s date range, e.g. "patents since 2020" -> "2020-01-01", "2018-2022" -> startDate "2018-01-01".'),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional()
        .describe('Only return patents published on or before this date (YYYY-MM-DD). Derive from the user\'s range, e.g. "2018-2022" -> endDate "2022-12-31".'),
    }),
    execute: async ({ query, maxResults, jurisdiction, startDate, endDate }, options) => {
      const userId = (options as any)?.experimental_context?.userId;
      const sessionId = (options as any)?.experimental_context?.sessionId;
      const userTier = (options as any)?.experimental_context?.userTier;
      const valyuAccessToken = (options as any)?.experimental_context?.valyuAccessToken;
      const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === 'development';

      try {
        // Check if we have either a Valyu token (OAuth) or server API key
        const hasValyuToken = !!valyuAccessToken;
        const hasServerApiKey = !!process.env.VALYU_API_KEY;

        if (!hasValyuToken && !hasServerApiKey) {
          return "❌ Valyu API not configured. Please sign in with Valyu or configure server API key.";
        }

        // Keep result counts small - patent documents are large and the
        // truncated results still accumulate in the model's context.
        const clampedMaxResults = Math.min(Math.max(maxResults || 6, 1), 10);

        // Map the requested jurisdiction to the public Valyu patent source ids.
        // Keep this a flat map of the two approved consumer source ids - no
        // internal routing hints.
        const JURISDICTION_SOURCES: Record<'us' | 'ep' | 'all', string[]> = {
          us: ["valyu/valyu-patents"],
          ep: ["valyu/valyu-patents-epo"],
          all: ["valyu/valyu-patents", "valyu/valyu-patents-epo"],
        };
        const selected = jurisdiction ?? 'all';
        const includedSources = JURISDICTION_SOURCES[selected];

        // The Valyu date params bias relevance but do NOT hard-filter patent
        // results, so we over-fetch when a date range is set and enforce the
        // range ourselves below. Capped at the API's max of 20.
        const hasDateFilter = !!(startDate || endDate);
        const fetchCount = hasDateFilter ? Math.min(20, clampedMaxResults * 3) : clampedMaxResults;

        // Call Valyu API (via proxy if user has OAuth token, otherwise direct)
        const response = await callValyuApi(
          '/v1/deepsearch',
          {
            query,
            max_num_results: fetchCount,
            included_sources: includedSources,
            // Date hint (publication date). Omit keys when unset.
            ...(startDate ? { start_date: startDate } : {}),
            ...(endDate ? { end_date: endDate } : {}),
          },
          valyuAccessToken
        );

        console.log("[PatentSearch] Response received, results:", response?.results?.length || 0);

        // Enforce the date range by publication date (the API does not), then
        // trim back to the number of results the caller actually asked for.
        const inRange = (p: any): boolean => {
          if (!hasDateFilter) return true;
          const pub = p?.publication_date || p?.metadata?.date_published;
          if (!pub) return false; // no date -> can't confirm it's in range, drop it
          const d = String(pub).slice(0, 10);
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        };
        const filteredResults = (response?.results || []).filter(inRange).slice(0, clampedMaxResults);
        if (hasDateFilter) {
          console.log(`[PatentSearch] Date filter ${startDate || '*'}..${endDate || '*'}: ${response?.results?.length || 0} -> ${filteredResults.length} in range`);
        }

        await track("Valyu API Call", {
          toolType: "patentSearch",
          query: query,
          resultCount: filteredResults.length,
        });

        // Cache full patent content and return truncated results
        const {
          extractPatentAbstract,
          parsePatentMetadata,
          extractPatentNumber,
          extractPatentFigures,
          getPatentDisplay,
        } = await import('./patent-utils');
        const { cachePatent, clearPatentIndices } = await import('./db');

        // CRITICAL: Clear old indices before caching new search results
        // This ensures readFullPatent always retrieves from the MOST RECENT search
        if (sessionId) {
          console.log('[PatentSearch] Clearing old patent indices for session:', sessionId.substring(0, 8));
          await clearPatentIndices(sessionId);
          // Note: Patent cache cleanup is handled by Vercel Cron every hour (see vercel.json)
        }

        const truncatedResults = await Promise.all(
          filteredResults.map(async (patent: any, index: number) => {
            // The API returns a rich structured metadata object - prefer it and
            // use content parsing only as a fallback for fields it omits.
            const apiMeta = (patent.metadata || {}) as Record<string, any>;
            const parsed = parsePatentMetadata(patent.content);
            const abstract = apiMeta.abstract || extractPatentAbstract(patent.content);

            // Jurisdiction-aware identity (country, kind code, ST.16 triplet).
            const display = getPatentDisplay(apiMeta, patent.content);

            // Figures: prefer the API's signed image-url map, fall back to
            // absolute markdown image refs in the content.
            const figures = extractPatentFigures(patent.content, patent.image_url || patent.imageUrl);

            // Assignee/applicant: US uses parties_assignees_name; EPO uses applicants[].
            const assigneeName =
              apiMeta.parties_assignees_name ||
              apiMeta.applicants?.[0]?.name ||
              parsed.assignees?.[0]?.name;

            // IPC and CPC kept separate (not interchangeable).
            const ipc =
              (Array.isArray(apiMeta.ipcr_classifications)
                ? apiMeta.ipcr_classifications.map((c: any) => c?.raw).filter(Boolean)
                : undefined) || parsed.ipc;
            const cpc = apiMeta.cpc_classifications || parsed.cpc;

            // Allowlisted display metadata (no internal API field names leak to
            // the public client; canonical number for stable cache keys).
            const displayMetadata = {
              patent_number: display.formatted,
              country: display.country,
              kind_code: display.kindCode,
              status: display.status,
              application_number: apiMeta.application_number || parsed.applicationNumber,
              filing_date: apiMeta.filing_date || parsed.filingDate,
              date_published: apiMeta.date_published || parsed.publicationDate,
              priority_date: parsed.priorityDate,
              parties_assignees_name: assigneeName,
              number_of_claims: apiMeta.number_of_claims || parsed.claimsCount,
              ipcr_section: apiMeta.ipcr_section,
              ipcr_class: apiMeta.ipcr_class,
              ipcr_subclass: apiMeta.ipcr_subclass,
              ipc,
              cpc,
              total_citations: apiMeta.total_citations,
              patent_citations: apiMeta.patent_citations,
              designated_states: apiMeta.designated_states,
              language: apiMeta.language,
              figures,
            };

            // Stable cache key: canonical triplet, else a per-index sentinel so
            // multiple "Unknown" foreign results can't collide and overwrite.
            const canonical = extractPatentNumber(patent.content, patent.title);
            const patentNumber =
              display.number ? display.formatted
              : canonical !== 'Unknown' ? canonical
              : `UNKNOWN-${index}`;

            // Cache full patent content if we have a session
            // NOTE: Caches ALL unique patents (by patent_number) across multiple searches
            // If the same patent appears in multiple searches, updates expires_at to extend cache
            if (sessionId) {
              try {
                console.log(`[PatentSearch] Caching patent ${index}: ${patentNumber} for session ${sessionId.substring(0, 8)}...`);
                const result = await cachePatent({
                  session_id: sessionId,
                  patent_number: patentNumber,
                  patent_index: index,
                  title: patent.title,
                  url: patent.url,
                  abstract: abstract,
                  full_content: patent.content,
                  metadata: displayMetadata,
                });
                if (result.error) {
                  console.error(`[PatentSearch] Cache error for patent ${index}:`, result.error);
                } else {
                  console.log(`[PatentSearch] ✓ Cached patent ${index}`);
                }
              } catch (cacheError) {
                console.error('[PatentSearch] Failed to cache patent:', cacheError);
                // Continue even if caching fails
              }
            } else {
              console.warn('[PatentSearch] No sessionId - skipping cache');
            }

            // Figures (signed image URLs) are large and useless to the model -
            // they are cached above and fetched by the UI from /api/patents/figures.
            // Only the COUNT goes into the tool result the model ingests.
            const { figures: _figures, ...metadataForModel } = displayMetadata;

            // Return truncated version with just abstract
            return {
              patentIndex: index,
              patentNumber: display.formatted,
              title: patent.title,
              abstract: abstract,
              content: abstract, // For UI compatibility - shows in patent cards
              url: patent.url,
              country: display.country,
              kindCode: display.kindCode,
              status: display.status,
              assignees: assigneeName ? [assigneeName] : [],
              filingDate: displayMetadata.filing_date,
              publicationDate: displayMetadata.date_published,
              claimsCount: displayMetadata.number_of_claims,
              figureCount: figures.length,
              metadata: metadataForModel,
              relevance_score: patent.relevance_score,
              fullContentCached: !!sessionId,
              // Keep original fields for UI compatibility
              source: patent.source,
              data_type: patent.data_type,
            };
          })
        );

        // Debug: Count cache successes/failures
        const cacheStats = {
          sessionId: sessionId ? `${sessionId.substring(0, 8)}...` : 'NONE',
          patentsCached: sessionId ? truncatedResults.length : 0,
        };
        console.log('[PatentSearch] Cache stats:', cacheStats);

        // Reflect what was actually queried (never advertise uncovered offices).
        const displaySource =
          selected === 'us' ? 'USPTO Patents'
          : selected === 'ep' ? 'EPO Patents'
          : 'USPTO + EPO Patents';

        return JSON.stringify({
          type: "patents",
          query: query,
          jurisdiction: selected,
          ...(hasDateFilter ? { dateFilter: { startDate: startDate || null, endDate: endDate || null } } : {}),
          resultCount: truncatedResults.length,
          results: truncatedResults,
          displaySource,
          note: `IMPORTANT: Abstracts only${hasDateFilter ? `, filtered to publication dates ${startDate || 'any'}..${endDate || 'any'}` : ''} - Full content cached for session ${cacheStats.sessionId} (${cacheStats.patentsCached} patents). To access complete patent details (claims, description, citations, figures), use readFullPatent tool with the patentIndex field from these results. Example: readFullPatent({patentIndex: 0}) for the first patent, readFullPatent({patentIndex: 2}) for the third patent, etc.`,
          _debug: cacheStats,
        });
      } catch (error) {
        return `❌ Error searching patents: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }
    },
  }),

  readFullPatent: tool({
    description: `Retrieve complete patent details (full claims, description, citations) for patents from your most recent patentSearch.

    WHEN TO USE THIS TOOL:
    - User asks for "full claims" or "detailed claims"
    - User asks for "claim chart" or "claim mapping"
    - User asks for "FTO analysis" or "freedom to operate"
    - User asks for "detailed technical description" or "technical implementation"
    - User asks for "invalidation search" or "prior art mapping"
    - User need specific claim limitations or detailed technical specifications
    - User wants to compare patents at the claim level

    HOW TO USE:
    1. After running patentSearch, each patent result has a "patentIndex" field (0-19)
    2. Use that patentIndex to retrieve the full patent: readFullPatent({patentIndex: 3})
    3. You can call this multiple times for different patents in the same conversation

    EXAMPLE WORKFLOW:
    - patentSearch returns 10 patents with abstracts
    - You identify patents at index 2, 5, and 7 as most relevant
    - Call readFullPatent({patentIndex: 2}), readFullPatent({patentIndex: 5}), readFullPatent({patentIndex: 7})
    - Now you have full claims and descriptions to create detailed analysis

    The abstract from patentSearch is NOT sufficient for:
    - Claim chart creation (need full claim text)
    - FTO analysis (need claim-by-claim review)
    - Technical comparison (need detailed descriptions)
    - Finding specific technical limitations

    Note: Patents are cached for 1 hour after patentSearch. If this tool returns an error,
    run patentSearch again to refresh the cache.`,
    inputSchema: z.object({
      patentIndex: z.number().min(0).max(19).describe('The patentIndex field from the patentSearch results (0-19). Each patent in the search results has this field.'),
      sections: z.array(z.enum(['abstract', 'claims', 'description', 'citations', 'drawings', 'all']))
        .optional()
        .describe('Specific sections to retrieve (default: all sections). Options: "claims" (patent claims only), "description" (detailed technical description), "citations" (prior art citations), "drawings" (description of figures), "all" (everything)')
    }),
    execute: async ({ patentIndex, sections }, options) => {
      const sessionId = (options as any)?.experimental_context?.sessionId;

      console.log('[ReadFullPatent] Called with:', { patentIndex, sections, sessionId });

      if (!sessionId) {
        console.error('[ReadFullPatent] No sessionId provided');
        return JSON.stringify({
          error: true,
          message: 'No active session. Please try your search again.'
        });
      }

      try {
        const { getFullPatent } = await import('./db');
        const { parsePatentSections, extractClassifications, extractPatentFigures } = await import('./patent-utils');

        console.log('[ReadFullPatent] Fetching patent from cache:', { sessionId, patentIndex });

        // Retrieve cached patent
        const { data: cachedPatent, error } = await getFullPatent(sessionId, patentIndex);

        console.log('[ReadFullPatent] Cache result:', {
          found: !!cachedPatent,
          error: error,
          patentNumber: cachedPatent?.patentNumber || cachedPatent?.patent_number,
          patentIndex: cachedPatent?.patentIndex || cachedPatent?.patent_index,
        });

        if (error) {
          console.error('[ReadFullPatent] Database error:', error);
          return JSON.stringify({
            error: true,
            message: `Database error: ${JSON.stringify(error)}`
          });
        }

        if (!cachedPatent) {
          console.warn('[ReadFullPatent] Patent not found at index', patentIndex);
          return JSON.stringify({
            error: true,
            message: `Patent at index ${patentIndex} not found in cache. This usually means:\n1. The cache expired (lasts 1 hour)\n2. No patent was found at this index in your MOST RECENT search\n3. You're trying to access results from an old search\n\nSolution: Run a NEW patentSearch to refresh the cache, then try again.`
          });
        }

        // Parse the requested sections
        const parsedSections = parsePatentSections(
          cachedPatent.fullContent || cachedPatent.full_content,
          sections
        );

        // Parse metadata if it's a string
        let metadata: any = cachedPatent.metadata;
        if (typeof metadata === 'string') {
          try {
            metadata = JSON.parse(metadata);
          } catch (e) {
            metadata = {};
          }
        }

        const fullContent = cachedPatent.fullContent || cachedPatent.full_content || '';
        const classifications = {
          ipc: metadata?.ipc || extractClassifications(fullContent).ipc,
          cpc: metadata?.cpc || extractClassifications(fullContent).cpc,
        };

        // Figures: give the model only labels/count for citing "FIG. N" - the
        // signed image URLs are large and are rendered by the UI from the
        // cache, never sent into the model's context.
        const cachedFigures = metadata?.figures?.length
          ? metadata.figures
          : extractPatentFigures(fullContent);
        const figureLabels = cachedFigures
          .map((f: any, i: number) => f.label || `FIG. ${i + 1}`);

        // Don't echo the cached figure URLs back through the model.
        const { figures: _figs, ...metadataForModel } = metadata || {};

        return JSON.stringify({
          success: true,
          patentIndex: patentIndex,
          patentNumber: cachedPatent.patentNumber || cachedPatent.patent_number,
          country: metadata?.country,
          kindCode: metadata?.kind_code,
          status: metadata?.status,
          priorityDate: metadata?.priority_date,
          title: cachedPatent.title,
          url: cachedPatent.url,
          metadata: metadataForModel,
          classifications,
          figureCount: cachedFigures.length,
          figureLabels,
          sections: parsedSections,
          note: 'Use this detailed information to create element-by-element claim charts (cite col:line / paragraph / FIG. N), perform jurisdiction-specific FTO analysis on in-force granted claims, or conduct deep technical comparison. Every legal/validity statement must cite the exact patent and passage.'
        });

      } catch (error) {
        return JSON.stringify({
          error: true,
          message: `Failed to retrieve patent: ${error instanceof Error ? error.message : 'Unknown error'}`
        });
      }
    },
  }),

  analyzePatents: tool({
    description: `Deeply read and synthesize the FULL TEXT of one or more patents (claims, description, citations) to answer a specific analytical question. Use this INSTEAD of readFullPatent whenever the user wants analysis - claim charts, FTO assessment, prior-art mapping, novelty, or technical comparison across patents.

    This runs a dedicated patent-analyst subagent that reads the full documents in an isolated context and returns ONLY a compact, citation-rich synthesis - so deep analysis does not bloat the conversation.

    Provide the patentIndex values (from your most recent patentSearch) and a precise task, e.g. "element-by-element claim chart for claim 1 of patentIndex 0 versus patentIndex 2" or "is patentIndex 3 anticipated by patentIndex 1?".`,
    inputSchema: z.object({
      task: z.string().describe('The precise analysis question, including which patents to compare and what output is wanted (e.g. claim chart, FTO, novelty assessment).'),
      patentIndices: z.array(z.number().min(0).max(19)).min(1).max(5)
        .describe('patentIndex values from the most recent patentSearch (1-5 patents).'),
    }),
    execute: async ({ task, patentIndices }, options) => {
      const sessionId = (options as any)?.experimental_context?.sessionId;
      const abortSignal = (options as any)?.abortSignal;

      if (!sessionId) {
        return JSON.stringify({ error: true, message: 'No active session. Run patentSearch first, then retry.' });
      }

      try {
        const { getFullPatent } = await import('./db');
        const { parsePatentSections } = await import('./patent-utils');

        // Build the heavy context for the subagent ONLY. A high per-section cap
        // is fine here because this content is ephemeral - it lives in the
        // subagent's prompt and never enters the main conversation.
        const docs: string[] = [];
        for (const idx of patentIndices) {
          const { data: cached } = await getFullPatent(sessionId, idx);
          if (!cached) continue;
          const content = (cached as any).fullContent || (cached as any).full_content || '';
          const num = (cached as any).patentNumber || (cached as any).patent_number || `patentIndex ${idx}`;
          const sections = parsePatentSections(content, ['all'], 30000);
          docs.push(
            `=== ${num} (patentIndex ${idx}) — ${(cached as any).title || ''} ===\n` +
            (sections.abstract ? `ABSTRACT:\n${sections.abstract}\n\n` : '') +
            (sections.claims ? `CLAIMS:\n${sections.claims}\n\n` : '') +
            (sections.description ? `DESCRIPTION:\n${sections.description}\n\n` : '') +
            (sections.citations ? `CITATIONS:\n${sections.citations}\n` : '')
          );
        }

        if (!docs.length) {
          return JSON.stringify({ error: true, message: 'None of the requested patents were found in cache. Run a fresh patentSearch (cache lasts 1 hour) and retry.' });
        }

        // Mirror the main route's model selection (direct key vs gateway).
        const model = process.env.OPENAI_API_KEY ? openai('gpt-5.4-mini') : 'openai/gpt-5.4-mini';

        const { text } = await generateText({
          model,
          maxOutputTokens: 2000,
          abortSignal,
          system: 'You are an expert patent analyst. Read the provided full-text patents and answer the task precisely. For every claim or legal statement, cite the patent number and the exact location (column:line, paragraph, or FIG. N). When asked for a claim chart, decompose the independent claim into discrete limitations and map each to a specific passage. Be concise and return only the finished analysis - no preamble.',
          prompt: `TASK:\n${task}\n\nPATENTS:\n${docs.join('\n')}`,
        });

        await track('Valyu API Call', { toolType: 'analyzePatents', query: task, resultCount: docs.length });

        // Only the compact synthesis enters the main conversation.
        return JSON.stringify({ type: 'patent_analysis', task, patentsAnalyzed: patentIndices, analysis: text });
      } catch (error) {
        return JSON.stringify({ error: true, message: `Analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}` });
      }
    },
  }),

  webSearch: tool({
    description: "Search the web for general information on any topic",
    inputSchema: z.object({
      query: z.string().describe('Search query for any topic'),
      maxResults: z.number().min(1).max(20).optional().default(5).describe('Maximum number of results'),
    }),
    execute: async ({ query, maxResults }, options) => {
      const userId = (options as any)?.experimental_context?.userId;
      const sessionId = (options as any)?.experimental_context?.sessionId;
      const userTier = (options as any)?.experimental_context?.userTier;
      const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === 'development';

      try {
        const valyu = new Valyu(process.env.VALYU_API_KEY, "https://api.valyu.ai/v1");

        const response = await valyu.search(query, {
          searchType: "all" as const,
          maxNumResults: maxResults || 5,
          isToolCall: true,
        });

        await track("Valyu API Call", {
          toolType: "webSearch",
          query: query,
          resultCount: response?.results?.length || 0,
        });

        // Lean projection - the model never needs raw full bodies, and keeping
        // them out of the result keeps the conversation context small.
        const lean = (response?.results || []).slice(0, maxResults || 5).map((r: any) => ({
          title: r.title,
          url: r.url,
          source: r.source,
          snippet: typeof r.content === 'string' ? r.content.slice(0, 1200) : undefined,
        }));

        return JSON.stringify({
          type: "web_search",
          query: query,
          resultCount: lean.length,
          results: lean,
        });
      } catch (error) {
        return `❌ Error performing web search: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }
    },
  }),
};

// Function to get tools based on user authentication status
export function getToolsForUser(isAuthenticated: boolean) {
  if (isAuthenticated) {
    return healthcareTools;
  }

  // For anonymous users, exclude the cache-backed deep-read tools
  const { readFullPatent, analyzePatents, ...anonymousTools } = healthcareTools;
  return anonymousTools;
}

// Export with both names for compatibility
export const patentTools = healthcareTools;
export const biomedicalTools = healthcareTools; // Legacy alias

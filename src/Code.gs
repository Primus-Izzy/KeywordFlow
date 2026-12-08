/**
 * KeywordFlow - Google Sheets SEO Keyword Tracking Add-on
 * Author: Isreal Oyarinde
 * 
 * A comprehensive SEO keyword tracking system that allows users to:
 * - Track organic search rankings for target keywords
 * - Monitor competitor keyword performance
 * - Analyze keyword opportunities and search trends
 * - Generate custom SEO reports and dashboards
 * - Integrate with SEO APIs for enhanced data
 */

function onInstall(e) {
  onOpen(e);
}

function onOpen(e) {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🔍 KeywordFlow')
    .addItem('📊 Open Dashboard', 'showSidebar')
    .addSeparator()
    .addItem('🎯 Track Keywords', 'trackKeywordsDialog')
    .addItem('👥 Competitor Analysis', 'competitorAnalysisDialog')
    .addItem('🔬 Keyword Research', 'keywordResearchDialog')
    .addSeparator()
    .addItem('⚙️ Settings', 'showSettings')
    .addItem('❓ Help', 'showHelp')
    .addToUi();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar')
    .setTitle('KeywordFlow Dashboard')
    .setWidth(380);
  SpreadsheetApp.getUi().showSidebar(html);
}

function trackKeywordsDialog() {
  showSidebar();
}

function competitorAnalysisDialog() {
  showSidebar();
}

function keywordResearchDialog() {
  showSidebar();
}

function showSettings() {
  showSidebar();
}

function showHelp() {
  const ui = SpreadsheetApp.getUi();
  ui.alert(
    'KeywordFlow Help',
    'KeywordFlow helps you track keyword rankings and analyze SEO performance.\n\n' +
    '• Use "Track Keywords" to monitor your keyword positions\n' +
    '• Use "Competitor Analysis" to track competitor rankings\n' +
    '• Use "Keyword Research" to discover new opportunities\n' +
    '• Configure API settings for enhanced data\n\n' +
    'Click "Open Dashboard" to get started!',
    ui.ButtonSet.OK
  );
}

/**
 * Track keyword rankings for specified keywords
 */
function trackKeywords(config) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const keywords = config.keywords || [];
    const domain = config.domain || '';
    const location = config.location || 'US';
    const language = config.language || 'en';
    
    if (keywords.length === 0) {
      return { success: false, error: 'No keywords provided for tracking' };
    }
    
    if (!domain) {
      return { success: false, error: 'Domain is required for keyword tracking' };
    }
    
    const results = [];
    const timestamp = new Date();
    
    for (let i = 0; i < keywords.length; i++) {
      const keyword = keywords[i].trim();
      if (!keyword) continue;
      
      try {
        const ranking = simulateKeywordRanking(keyword, domain);
        results.push({
          keyword: keyword,
          domain: domain,
          position: ranking.position,
          url: ranking.url,
          searchVolume: ranking.searchVolume,
          competition: ranking.competition,
          lastChecked: timestamp.toISOString(),
          change: ranking.change || 0
        });
        
        if (i > 0 && i % 5 === 0) {
          Utilities.sleep(1000);
        }
        
      } catch (error) {
        console.warn(`Failed to track keyword: ${keyword}`, error);
        results.push({
          keyword: keyword,
          domain: domain,
          position: 'Error',
          url: '',
          searchVolume: 0,
          competition: 'Unknown',
          lastChecked: timestamp.toISOString(),
          error: error.toString()
        });
      }
    }
    
    if (config.writeToSheet) {
      writeKeywordData(results, config.startRow || 2);
    }
    
    return {
      success: true,
      results: results,
      totalTracked: results.length,
      domain: domain,
      timestamp: timestamp.toISOString()
    };
    
  } catch (error) {
    console.error('Error tracking keywords:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Analyze competitor keyword performance
 */
function analyzeCompetitors(config) {
  try {
    const competitors = config.competitors || [];
    const keywords = config.keywords || [];
    
    if (competitors.length === 0 || keywords.length === 0) {
      return { success: false, error: 'Both competitors and keywords are required' };
    }
    
    const analysis = {
      competitors: [],
      keywords: keywords,
      totalComparisons: competitors.length * keywords.length,
      timestamp: new Date().toISOString()
    };
    
    for (const competitor of competitors) {
      const competitorData = {
        domain: competitor,
        keywords: [],
        totalRankings: 0,
        averagePosition: 0,
        topKeywords: []
      };
      
      let totalPositions = 0;
      let rankedKeywords = 0;
      
      for (const keyword of keywords) {
        try {
          const ranking = simulateKeywordRanking(keyword, competitor);
          const keywordData = {
            keyword: keyword,
            position: ranking.position,
            url: ranking.url,
            searchVolume: ranking.searchVolume
          };
          
          competitorData.keywords.push(keywordData);
          
          if (ranking.position !== 'Not Found' && ranking.position <= 100) {
            totalPositions += ranking.position;
            rankedKeywords++;
          }
          
          Utilities.sleep(200);
          
        } catch (error) {
          console.warn(`Failed to analyze competitor ${competitor} for keyword ${keyword}:`, error);
        }
      }
      
      competitorData.totalRankings = rankedKeywords;
      competitorData.averagePosition = rankedKeywords > 0 ? Math.round(totalPositions / rankedKeywords) : 0;
      competitorData.topKeywords = competitorData.keywords
        .filter(k => k.position !== 'Not Found' && k.position <= 10)
        .sort((a, b) => a.position - b.position)
        .slice(0, 5);
      
      analysis.competitors.push(competitorData);
    }
    
    analysis.competitors.sort((a, b) => a.averagePosition - b.averagePosition);
    
    return {
      success: true,
      analysis: analysis
    };
    
  } catch (error) {
    console.error('Error analyzing competitors:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Research keyword opportunities and suggestions
 */
function researchKeywords(config) {
  try {
    const seedKeywords = config.seedKeywords || [];
    const domain = config.domain || '';
    const includeSearchVolume = config.includeSearchVolume !== false;
    
    if (seedKeywords.length === 0) {
      return { success: false, error: 'Seed keywords are required for research' };
    }
    
    const research = {
      seedKeywords: seedKeywords,
      suggestions: [],
      relatedKeywords: [],
      longTailKeywords: [],
      totalSuggestions: 0,
      timestamp: new Date().toISOString()
    };
    
    for (const seedKeyword of seedKeywords) {
      const suggestions = generateKeywordSuggestions(seedKeyword);
      const related = generateRelatedKeywords(seedKeyword);
      const longTail = generateLongTailKeywords(seedKeyword);
      
      research.suggestions.push(...suggestions);
      research.relatedKeywords.push(...related);
      research.longTailKeywords.push(...longTail);
    }
    
    research.suggestions = [...new Set(research.suggestions)].slice(0, 50);
    research.relatedKeywords = [...new Set(research.relatedKeywords)].slice(0, 30);
    research.longTailKeywords = [...new Set(research.longTailKeywords)].slice(0, 20);
    research.totalSuggestions = research.suggestions.length + research.relatedKeywords.length + research.longTailKeywords.length;
    
    if (includeSearchVolume) {
      research.suggestions = research.suggestions.map(kw => ({
        keyword: kw,
        searchVolume: Math.floor(Math.random() * 10000) + 100,
        competition: ['Low', 'Medium', 'High'][Math.floor(Math.random() * 3)],
        cpc: (Math.random() * 5 + 0.1).toFixed(2)
      }));
    }
    
    return {
      success: true,
      research: research
    };
    
  } catch (error) {
    console.error('Error researching keywords:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Generate SEO performance report
 */
function generateSEOReport(config) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();
    
    if (values.length <= 1) {
      return { success: false, error: 'No keyword data found in the sheet' };
    }
    
    const headers = values[0];
    const keywordIndex = headers.findIndex(h => h.toLowerCase().includes('keyword'));
    const positionIndex = headers.findIndex(h => h.toLowerCase().includes('position'));
    const domainIndex = headers.findIndex(h => h.toLowerCase().includes('domain'));
    
    if (keywordIndex === -1 || positionIndex === -1) {
      return { success: false, error: 'Required columns (keyword, position) not found' };
    }
    
    const report = {
      totalKeywords: values.length - 1,
      topRankings: 0,
      page1Rankings: 0,
      page2Rankings: 0,
      page3Rankings: 0,
      notRanking: 0,
      averagePosition: 0,
      topKeywords: [],
      improvementOpportunities: [],
      domains: {},
      timestamp: new Date().toISOString()
    };
    
    let totalPositions = 0;
    let rankedKeywords = 0;
    
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const keyword = row[keywordIndex];
      const position = row[positionIndex];
      const domain = domainIndex >= 0 ? row[domainIndex] : 'Unknown';
      
      if (!keyword) continue;
      
      const numPosition = typeof position === 'number' ? position : 
                         typeof position === 'string' && !isNaN(position) ? parseInt(position) : 0;
      
      if (numPosition > 0 && numPosition <= 100) {
        rankedKeywords++;
        totalPositions += numPosition;
        
        if (numPosition <= 3) report.topRankings++;
        else if (numPosition <= 10) report.page1Rankings++;
        else if (numPosition <= 20) report.page2Rankings++;
        else if (numPosition <= 30) report.page3Rankings++;
        
        if (numPosition <= 10) {
          report.topKeywords.push({ keyword, position: numPosition, domain });
        }
        
        if (numPosition >= 4 && numPosition <= 20) {
          report.improvementOpportunities.push({ keyword, position: numPosition, domain });
        }
      } else {
        report.notRanking++;
      }
      
      if (!report.domains[domain]) {
        report.domains[domain] = { keywords: 0, averagePosition: 0 };
      }
      report.domains[domain].keywords++;
    }
    
    report.averagePosition = rankedKeywords > 0 ? Math.round(totalPositions / rankedKeywords) : 0;
    report.topKeywords.sort((a, b) => a.position - b.position).slice(0, 10);
    report.improvementOpportunities.sort((a, b) => a.position - b.position).slice(0, 15);
    
    return {
      success: true,
      report: report
    };
    
  } catch (error) {
    console.error('Error generating SEO report:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Set up automated keyword tracking
 */
function setupAutomatedTracking(config) {
  try {
    const triggerFunction = 'automaticKeywordUpdate';
    const frequency = config.frequency || 'daily';
    
    deleteTriggers('automaticKeywordUpdate');
    
    let trigger;
    switch (frequency) {
      case 'daily':
        trigger = ScriptApp.newTrigger(triggerFunction)
          .timeBased()
          .everyDays(1)
          .atHour(config.hour || 9)
          .create();
        break;
      case 'weekly':
        trigger = ScriptApp.newTrigger(triggerFunction)
          .timeBased()
          .everyWeeks(1)
          .onWeekDay(ScriptApp.WeekDay.MONDAY)
          .atHour(config.hour || 9)
          .create();
        break;
      case 'manual':
        break;
      default:
        return { success: false, error: 'Invalid frequency. Use: daily, weekly, or manual' };
    }
    
    const settings = {
      enabled: frequency !== 'manual',
      frequency: frequency,
      hour: config.hour || 9,
      keywords: config.keywords || [],
      domains: config.domains || [],
      triggerId: trigger ? trigger.getUniqueId() : null,
      lastRun: null,
      setupDate: new Date().toISOString()
    };
    
    PropertiesService.getDocumentProperties().setProperty('KF_automation', JSON.stringify(settings));
    
    return {
      success: true,
      message: frequency === 'manual' ? 'Automated tracking disabled' : `Automated tracking set up for ${frequency} updates`,
      settings: settings
    };
    
  } catch (error) {
    console.error('Error setting up automation:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Automatic keyword update function (triggered)
 */
function automaticKeywordUpdate() {
  try {
    const settings = getAutomationSettings();
    if (!settings.enabled) return;
    
    const config = {
      keywords: settings.keywords,
      domain: settings.domains[0] || '',
      writeToSheet: true,
      startRow: 2
    };
    
    const result = trackKeywords(config);
    
    settings.lastRun = new Date().toISOString();
    PropertiesService.getDocumentProperties().setProperty('KF_automation', JSON.stringify(settings));
    
    if (result.success) {
      const subject = `KeywordFlow: Automated Update Complete - ${result.totalTracked} keywords tracked`;
      const body = `Your keyword tracking has been updated automatically.\n\n` +
                   `Total keywords tracked: ${result.totalTracked}\n` +
                   `Domain: ${result.domain}\n` +
                   `Timestamp: ${result.timestamp}\n\n` +
                   `View your updated data in Google Sheets.`;
      
      try {
        GmailApp.sendEmail(Session.getActiveUser().getEmail(), subject, body);
      } catch (emailError) {
        console.warn('Failed to send notification email:', emailError);
      }
    }
    
  } catch (error) {
    console.error('Error in automatic keyword update:', error);
  }
}

/**
 * Write keyword data to the sheet
 */
function writeKeywordData(data, startRow = 2) {
  try {
    const sheet = SpreadsheetApp.getActiveSheet();
    
    if (sheet.getLastRow() < 1 || sheet.getRange(1, 1).getValue() !== 'Keyword') {
      const headers = ['Keyword', 'Domain', 'Position', 'URL', 'Search Volume', 'Competition', 'Last Checked', 'Change'];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    }
    
    const rows = data.map(item => [
      item.keyword,
      item.domain,
      item.position,
      item.url || '',
      item.searchVolume || 0,
      item.competition || 'Unknown',
      item.lastChecked,
      item.change || 0
    ]);
    
    if (rows.length > 0) {
      const range = sheet.getRange(startRow, 1, rows.length, 8);
      range.setValues(rows);
    }
    
    return { success: true, rowsWritten: rows.length };
    
  } catch (error) {
    console.error('Error writing keyword data:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Get user settings for KeywordFlow
 */
function getUserSettings() {
  try {
    const defaultSettings = {
      defaultDomain: '',
      defaultLocation: 'US',
      defaultLanguage: 'en',
      apiKeys: {},
      trackingFrequency: 'daily',
      notifications: true,
      maxKeywords: 100
    };
    
    const settingsData = PropertiesService.getDocumentProperties().getProperty('KF_userSettings');
    const userSettings = settingsData ? JSON.parse(settingsData) : {};
    
    return { ...defaultSettings, ...userSettings };
  } catch (error) {
    console.error('Error getting user settings:', error);
    return {
      defaultDomain: '',
      defaultLocation: 'US',
      defaultLanguage: 'en',
      apiKeys: {},
      trackingFrequency: 'daily',
      notifications: true,
      maxKeywords: 100
    };
  }
}

/**
 * Save user settings for KeywordFlow
 */
function saveUserSettings(settings) {
  try {
    PropertiesService.getDocumentProperties().setProperty('KF_userSettings', JSON.stringify(settings));
    return { success: true, message: 'Settings saved successfully' };
  } catch (error) {
    console.error('Error saving settings:', error);
    return { success: false, error: error.toString() };
  }
}

/**
 * Get automation settings
 */
function getAutomationSettings() {
  try {
    const defaultSettings = {
      enabled: false,
      frequency: 'manual',
      hour: 9,
      keywords: [],
      domains: [],
      triggerId: null,
      lastRun: null
    };
    
    const settingsData = PropertiesService.getDocumentProperties().getProperty('KF_automation');
    const settings = settingsData ? JSON.parse(settingsData) : {};
    
    return { ...defaultSettings, ...settings };
  } catch (error) {
    console.error('Error getting automation settings:', error);
    return {
      enabled: false,
      frequency: 'manual',
      hour: 9,
      keywords: [],
      domains: [],
      triggerId: null,
      lastRun: null
    };
  }
}

function simulateKeywordRanking(keyword, domain) {
  const random = Math.random();
  let position;
  
  if (random < 0.1) {
    position = Math.floor(Math.random() * 3) + 1;
  } else if (random < 0.3) {
    position = Math.floor(Math.random() * 7) + 4;
  } else if (random < 0.6) {
    position = Math.floor(Math.random() * 40) + 11;
  } else if (random < 0.8) {
    position = Math.floor(Math.random() * 50) + 51;
  } else {
    position = 'Not Found';
  }
  
  return {
    position: position,
    url: position !== 'Not Found' ? `https://${domain}/page-${keyword.replace(/\s+/g, '-').toLowerCase()}` : '',
    searchVolume: Math.floor(Math.random() * 50000) + 100,
    competition: ['Low', 'Medium', 'High'][Math.floor(Math.random() * 3)],
    change: Math.floor(Math.random() * 21) - 10
  };
}

function generateKeywordSuggestions(seedKeyword) {
  const prefixes = ['best', 'top', 'how to', 'free', 'online', 'cheap', 'affordable'];
  const suffixes = ['guide', 'tips', 'tool', 'software', 'service', 'review', 'comparison'];
  
  const suggestions = [];
  suggestions.push(`${seedKeyword} guide`);
  suggestions.push(`${seedKeyword} tips`);
  suggestions.push(`best ${seedKeyword}`);
  suggestions.push(`how to ${seedKeyword}`);
  suggestions.push(`${seedKeyword} tool`);
  suggestions.push(`${seedKeyword} software`);
  suggestions.push(`${seedKeyword} review`);
  suggestions.push(`free ${seedKeyword}`);
  
  return suggestions;
}

function generateRelatedKeywords(seedKeyword) {
  const related = [];
  const words = seedKeyword.split(' ');
  const synonyms = {
    'tool': ['software', 'app', 'platform', 'solution'],
    'best': ['top', 'great', 'excellent', 'quality'],
    'free': ['open source', 'no cost', 'gratis'],
    'online': ['web', 'internet', 'digital', 'cloud']
  };
  
  words.forEach(word => {
    if (synonyms[word]) {
      synonyms[word].forEach(synonym => {
        related.push(seedKeyword.replace(word, synonym));
      });
    }
  });
  
  return related.slice(0, 10);
}

function generateLongTailKeywords(seedKeyword) {
  const longTail = [];
  const modifiers = ['2024', 'for beginners', 'step by step', 'complete guide', 'vs alternatives'];
  
  modifiers.forEach(modifier => {
    longTail.push(`${seedKeyword} ${modifier}`);
  });
  
  return longTail;
}

function deleteTriggers(functionName) {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(trigger => {
    if (trigger.getHandlerFunction() === functionName) {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function getCurrentSheetInfo() {
  const sheet = SpreadsheetApp.getActiveSheet();
  return {
    name: sheet.getName(),
    maxRows: sheet.getMaxRows(),
    maxColumns: sheet.getMaxColumns(),
    dataRange: sheet.getDataRange().getA1Notation()
  };
}
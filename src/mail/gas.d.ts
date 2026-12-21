// The few Apps Script services the mailer uses; @types/google-apps-script would be a whole package for these.
declare const UrlFetchApp: {
  fetch(
    url: string,
    params: {
      method?: "get" | "post";
      headers: Record<string, string>;
      muteHttpExceptions: boolean;
    },
  ): {
    getResponseCode(): number;
    getContentText(charset?: string): string;
    getContent(): number[];
    getHeaders(): Record<string, string>;
  };
};
declare const Utilities: {
  base64Encode(s: string): string;
  formatDate(date: Date, timeZone: string, format: string): string;
  sleep(ms: number): void;
};
declare const PropertiesService: {
  getScriptProperties(): {
    getProperty(key: string): string | null;
    setProperty(key: string, value: string): void;
    deleteProperty(key: string): void;
    getKeys(): string[];
  };
};
declare const MailApp: {
  sendEmail(message: {
    to: string;
    subject: string;
    body: string;
    htmlBody: string;
    name: string;
    replyTo: string;
  }): void;
};
declare const ScriptApp: {
  getProjectTriggers(): { getHandlerFunction(): string }[];
  deleteTrigger(trigger: { getHandlerFunction(): string }): void;
  newTrigger(name: string): {
    timeBased(): {
      atHour(hour: number): {
        everyDays(days: number): { create(): void };
      };
    };
  };
};
declare const Session: { getScriptTimeZone(): string };

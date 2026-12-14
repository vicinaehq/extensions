import { getApplications, getPreferenceValues, LocalStorage, showToast, Toast } from "@vicinae/api";
import { parse } from "csv-parse/sync";
import child_process from "child_process";
import process from "process";

interface Preference {
  database: string;
}

// eslint-disable-next-line no-unused-vars
type RejectFn = (reason: Error) => void;

/**
 * Utility function to show a toast message for CLI errors.
 * @param {Object} e - Error object with a `message` property.
 * @returns {void}
 *
 * Takes the error message from the CLI and shows a toast message with a human-readable description.
 * If the error is due to an invalid preference, the toast message will be "Invalid Preference: <preference name>".
 */
const showToastCliErrors = async (e: { message: string }): Promise<void> => {
  let invalidPreference = "";
  let toastMessage = e.message.trim();

  if (e.message.includes("Invalid credentials") || e.message.includes("Failed to load key file")) {
    toastMessage = "Invalid Credentials";
  } else if (e.message.includes("keepassxc-cli: No such file or directory") || e.message.includes("ENOENT")) {
    toastMessage = "KeePassXC not found";
  } else if (
    e.message.includes("Failed to open database file")
    || e.message.includes("Error while reading the database: Not a KeePass database")
  ) {
    invalidPreference = "KeePass Database";
  }

  if ("" !== invalidPreference) {
    toastMessage = `Invalid Preference: ${invalidPreference}`;
  }

  await showToast(Toast.Style.Failure, "Error", toastMessage);
};

class KeePassLoader {
  private static database: string;
  private static databasePassword: string;
  private static keepassxcCli: string | undefined;
  private static keepassxcCliArgs: string[] = [];
  private static keyFile: string;
  private static spawn = child_process.spawn;
  static {
    const preferences: Preference = getPreferenceValues();
    this.database = preferences.database;
  }

  /**
   * Check if the folder is valid for a search
   *
   * KeePassXC's search doesn't include all folders.
   * That function aims to replicate which folder is used.
   *
   * @param {string} folder - The folder to check.
   * @returns {boolean} - True if the folder is valid, false otherwise.
   */
  private static isValidFolder = (folder: string): boolean =>
    folder !== undefined
    && 0 < folder.length
    && !["Deprecated", "Recycle Bin", "Trash", "回收站"].some(exclude => folder.startsWith(exclude));

  /**
   * Error handler for the KeePassXC CLI's STDERR stream.
   *
   * If the error message contains the string "Enter password to unlock", or "Maximum depth of replacement has been reached",
   * or the error message is empty, the error is ignored. Otherwise, the error is rejected.
   *
   * @param reject - The function to call with the error message.
   * @returns A function to handle errors on the stderr stream.
   */
  private static cliStderrErrorHandler = (reject: RejectFn) => (data: Buffer) => {
    if (
      -1 != data.toString().indexOf("Enter password to unlock")
      || -1 != data.toString().indexOf("Maximum depth of replacement has been reached")
      || 0 == data.toString().trim().length
    ) {
      return;
    }

    reject(new Error(data.toString()));
  };

  /**
   * Converts a key file path into an option array for the KeePassXC CLI.
   *
   * If the key file string is not empty and not null, this function returns an array
   * with the "-k" option and the key file path. Otherwise, it returns an empty array.
   *
   * @param {string} keyFile - The key file path.
   * @returns {string[]} - An array with the "-k" option and the key file path, or an empty array.
   */
  private static convertIntoKeyFileOption = (keyFile: string): string[] =>
    "" != keyFile && null != keyFile ? ["-k", `${keyFile}`] : [];

  /**
   * Converts a string from the KeePassXC CLI into a sorted array of strings.
   *
   * The KeePassXC CLI returns a CSV string, which this function parses into an array
   * of strings. The array is sorted first by the title of the entry, and then by the
   * username of the entry.
   *
   * @param {string} entries - The string returned from the KeePassXC CLI.
   * @returns {string[][]} - A sorted array of strings, where each string contains the
   * information of an entry.
   */
  private static parseCsvEntries = (entries: string): string[][] => {
    let entriesArray = parse(entries, {
      delimiter: ",",
      from_line: 2,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      trim: true,
    })
      .sort((a: string[], b: string[]) => {
        // sort first by the title
        const titleComparison = a[1].localeCompare(b[1]);
        if (0 !== titleComparison) return titleComparison;
        // sort second by the username
        return a[2] ? (b[2] ? a[2].localeCompare(b[2]) : -1) : 1;
      })
      .filter((entry: string[]) => {
        // check if there is a nested folder and its validity
        const parts = entry[0].split("/");
        if (2 > parts.length) return true;
        return parts.every(part => this.isValidFolder(part));
      });
    entriesArray = entriesArray.map((entry: string[]) => {
      const parts = entry[0].split("/");
      entry[0] = parts.slice(1).join("/");
      return entry;
    });
    return entriesArray;
  };

  /**
   * Sets the password for the KeePass database.
   *
   * @param password The password to unlock the KeePass database.
   */
  private static setDatabasePassword = (password: string) => {
    this.databasePassword = password;
  };

  /**
   * Set the key file for the KeePass database.
   *
   * @param path The path to the key file.
   */
  private static setKeyFile = (path: string) => {
    this.keyFile = path;
  };

  /**
   * Find the installed KeePassXC application.
   *
   * @returns {Promise<void>} A promise that resolves nothing.
   *
   * This function uses the `getApplications` function from the `@vicinae/api` library
   * to get a list of all installed applications on the system. It then filters the list
   * to only include applications with the name "KeePassXC". If the list is not empty,
   * it sets the `keepassxcCli` class variable to the path of the found application.
   * If the list is empty, it does nothing.
   */
  static findApplication = async (): Promise<void> => {
    if ("win32" === process.platform) {
      this.keepassxcCli = "C:\\Program Files\\KeePassXC\\keepassxc-cli.exe";
    } else if ("linux" === process.platform) {
      const installedApplications = await getApplications();
      const apps = installedApplications.filter(application => "KeePassXC" == application.name);

      if (0 < apps.length) {
        if (apps[0].path.includes("flatpak")) {
          this.keepassxcCli = "flatpak";
          this.keepassxcCliArgs = ["run", "--branch=stable", "--command=keepassxc-cli", "org.keepassxc.KeePassXC"];
        } else if (apps[0].path.endsWith(".AppImage")) {
          this.keepassxcCli = apps[0].path;
          this.keepassxcCliArgs = ["keepassxc-cli"];
        } else if (apps[0].path.includes("/snap/")) {
          this.keepassxcCli = "/snap/bin/keepassxc-cli";
          this.keepassxcCliArgs = [];
        } else {
          this.keepassxcCli = "keepassxc-cli";
          this.keepassxcCliArgs = [];
        }
      }
    } else {
      throw new Error(`Unsupported platform: ${process.platform}`);
    }
  };

  /**
   * Cache the given credentials for later use.
   *
   * @param password The password to cache.
   * @param keyFile The path to the key file to cache.
   */
  static cacheCredentials = async (password: string, keyFile = "") => {
    await LocalStorage.setItem("databasePassword", password);
    await LocalStorage.setItem("keyFile", keyFile);
  };

  /**
   * Checks the given credentials to see if they are valid.
   *
   * @param databasePassword The password to unlock the KeePass database.
   * @param keyFile The path to the key file to unlock the KeePass database.
   * @returns A Promise that resolves if the credentials are valid, and rejects otherwise.
   */
  static checkCredentials = (databasePassword: string, keyFile: string) =>
    KeePassLoader.findApplication().then(
      () =>
        new Promise<void>((resolve, reject) => {
          const cli = this.spawn(`${this.keepassxcCli}`, [
            ...this.keepassxcCliArgs,
            "db-info",
            ...this.convertIntoKeyFileOption(keyFile),
            "-q",
            `${this.database}`,
          ]);

          cli.stdin.write(`${databasePassword}\n`);
          cli.stdin.end();
          cli.on("error", reject);
          cli.stderr.on("data", this.cliStderrErrorHandler(reject));
          cli.on("exit", code => {
            if (0 === code) {
              resolve();
            } else {
              reject(new Error("Invalid Credentials"));
            }
          });
        }),
    );

  /**
   * Removes the stored credentials from LocalStorage.
   *
   * This function deletes the cached database password and key file path
   * from LocalStorage, ensuring that the credentials are no longer stored
   * locally.
   */
  static deleteCredentialsCache = async () => {
    await LocalStorage.removeItem("databasePassword");
    await LocalStorage.removeItem("keyFile");
  };

  /**
   * Execute the keepassxc-cli command with the given options and
   * returns the result as a string.
   *
   * The function will reject the promise if an
   * error occurs during the execution of the command.
   *
   * @param {string[]} options - The options to pass to the keepassxc-cli command.
   * @returns {Promise<string>} The result of the command.
   */
  static execKeepassxcCli = (options: string[]): Promise<string> =>
    KeePassLoader.findApplication().then(
      () =>
        new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = [];
          const cli = this.spawn(`${this.keepassxcCli}`, [...this.keepassxcCliArgs, ...options]);
          const tryResolve = () => {
            if (ended && exited) {
              resolve(result);
            }
          };
          let ended = false;
          let exited = false;
          let result: string;

          cli.stdin.write(`${this.databasePassword}\n`);
          cli.stdin.end();
          cli.on("error", reject);
          cli.stderr.on("data", this.cliStderrErrorHandler(reject));
          cli.stdout.on("data", chunk => {
            chunks.push(chunk);
          });
          cli.stdout.on("end", () => {
            result = chunks.join("").toString();
            result = result.slice(0, result.length - 1);
            ended = true;
            tryResolve();
          });
          cli.on("exit", code => {
            if (0 === code) {
              exited = true;
              tryResolve();
            } else {
              reject(new Error(`Something went wrong when accessing the database (exit code: ${code})`));
            }
          });
        }),
    );

  /**
   * Load credentials from LocalStorage.
   *
   * If the credentials aren't stored in LocalStorage, it will return an empty object.
   * Otherwise, it will return the loaded credentials.
   *
   * @returns {Promise<{ databasePassword: string; keyFile: string }>} The loaded credentials.
   */
  static loadCredentialsCache = async (): Promise<{ databasePassword: string; keyFile: string }> => {
    const credentials: { databasePassword: string; keyFile: string } = {
      databasePassword: "",
      keyFile: "",
    };
    await LocalStorage.getItem("databasePassword").then(password => {
      credentials.databasePassword = password as string;
    });
    await LocalStorage.getItem("keyFile").then(keyFile => {
      credentials.keyFile = keyFile as string;
    });
    return credentials;
  };

  /**
   * Load entries from LocalStorage.
   *
   * If the entries aren't stored in LocalStorage, it will return an empty array.
   * Otherwise, it will return the parsed entries.
   *
   * @returns {Promise<string[][]>} The entries in a CSV format.
   */
  static loadEntriesCache = (): Promise<string[][]> =>
    LocalStorage.getItem("entries").then(entries =>
      entries == undefined ? [] : this.parseCsvEntries(entries as string),
    );

  /**
   * Refreshes the cache of the KeePass database entries.
   *
   * Calls the KeePassXC CLI to export the database entries in CSV format.
   * The exported entries are then cached and parsed into a sorted array
   * of strings.
   *
   * @returns {Promise<string[][]>} - A promise that resolves to the parsed
   * entries.
   */
  static refreshEntriesCache = (): Promise<string[][]> =>
    this.execKeepassxcCli([
      "export",
      ...this.convertIntoKeyFileOption(this.keyFile),
      "-q",
      "-f",
      "csv",
      `${this.database}`,
    ]).then(async entries => {
      await LocalStorage.setItem("entries", entries);
      return this.parseCsvEntries(entries);
    });

  /**
   * Sets the database password and key file path.
   *
   * @param {string} password - The password for the KeePass database.
   * @param {string} [keyFile=""] - The optional path to the key file.
   */
  static setCredentials = (password: string, keyFile: string = "") => {
    this.setDatabasePassword(password);
    this.setKeyFile(keyFile);
  };
}

export { KeePassLoader, showToastCliErrors };

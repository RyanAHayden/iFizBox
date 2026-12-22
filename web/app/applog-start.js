// F601: app.js's first import, so the app log's hooks (core/applog.js install) are in before any other module runs.
// SPDX-License-Identifier: GPL-3.0-or-later
import { install } from "./core/applog.js";

install();

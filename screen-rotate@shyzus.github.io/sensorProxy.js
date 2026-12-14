/* sensorProxy.js
* Copyright (C) 2025  kosmospredanie, shyzus
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU General Public License as published by
* the Free Software Foundation, either version 3 of the License, or
* (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU General Public License for more details.
*
* You should have received a copy of the GNU General Public License
* along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import Gio from 'gi://Gio';

export class SensorProxy {
  constructor(rotate_cb) {
    this._rotate_cb = rotate_cb;
    this._proxy = null;
    this._enabled = false;
    this._claimed = false;

    this._watcher_id = Gio.bus_watch_name(
      Gio.BusType.SYSTEM,
      'net.hadess.SensorProxy',
      Gio.BusNameWatcherFlags.NONE,
      this.appeared.bind(this),
      this.vanished.bind(this)
    );
  }

  destroy() {
    Gio.bus_unwatch_name(this._watcher_id);
    if (this._enabled) this.disable();
    this._proxy = null;
  }

  enable() {
    this._enabled = true;
    if (this._proxy === null) return;
    this._claim_accelerometer();
  }

  _claim_accelerometer() {
    if (!this._enabled || !this._proxy || this._claimed) return;
    this._proxy.call(
      'ClaimAccelerometer',
      null,
      Gio.DBusCallFlags.NONE,
      -1,
      null,
      (proxy, result) => {
        try {
          proxy.call_finish(result);
          this._claimed = true;
          this._read_initial_orientation();
        } catch (e) {
            console.error(`Screen Rotate: Sensor claim failed: ${e}`);
        }
      }
    );
  }

  _read_initial_orientation() {
    if (!this._enabled || !this._proxy) return;

    const variant = this._proxy.get_cached_property(
      'AccelerometerOrientation'
    );

    if (variant === null) return;

    const orientation = variant.deep_unpack();
    variant.unref();

    this._rotate_cb(orientation);
  }

  disable() {
    this._enabled = false;
    if (this._proxy === null) return;
    this._proxy.call('ReleaseAccelerometer', null, Gio.DBusCallFlags.NONE, -1, null, null);
    this._claimed = false;
  }

  appeared(_connection, _name, _name_owner) {
    this._proxy = Gio.DBusProxy.new_for_bus_sync(
      Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
      'net.hadess.SensorProxy', '/net/hadess/SensorProxy', 'net.hadess.SensorProxy',
      null);
    this._proxy.connect('g-properties-changed', this.properties_changed.bind(this));
    this._claim_accelerometer();
  }

  vanished(_connection, _name) {
    this._proxy = null;
    this._claimed = false;
  }

  get_accelerometer_orientation() {
    if (this._enabled) {
      let variant = this._proxy.get_cached_property('AccelerometerOrientation');
      let orientation = variant.deep_unpack();
      variant.unref();
      return orientation;
    }

    return undefined;
  }

  properties_changed(proxy, changed, _invalidated) {
    if (!this._enabled) return;
    let properties = changed.deep_unpack();
    for (let [name, value] of Object.entries(properties)) {
      if (name !== 'AccelerometerOrientation') continue;
      let target = value.deep_unpack();
      this._rotate_cb(target);
    }
  }
}

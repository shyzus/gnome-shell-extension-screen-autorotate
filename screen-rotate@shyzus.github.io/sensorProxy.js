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
import GLib from 'gi://GLib';

export class SensorProxy {
  constructor(rotate_cb) {
    this._rotate_cb = rotate_cb;
    this._proxy = null;
    this._connection = null;
    this._cancellable = null;
    this._claimed_owner = null;
  }

  destroy() {
    this.disable();
  }

  enable() {
    if (this._cancellable) return;
    this._cancellable = new Gio.Cancellable();
    this._open_connection(this._cancellable);
  }

  disable() {
    this._cancellable?.cancel();
    this._connection?.close(null, null);
    this._proxy = null;
    this._connection = null;
    this._cancellable = null;
    this._claimed_owner = null;
  }

  _open_connection(cancellable) {
    this._try(cancellable, () => Gio.DBusConnection.new_for_address(
      Gio.dbus_address_get_for_bus_sync(Gio.BusType.SYSTEM, null),
      Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
      null, cancellable, (_source, result) => this._try(cancellable, () => {
        const connection = Gio.DBusConnection.new_for_address_finish(result);
        if (cancellable.is_cancelled()) {
          connection.close(null, null);
          return;
        }
        this._connection = connection;
        this.appeared(connection, cancellable);
      })));
  }

  appeared(connection, cancellable) {
    Gio.DBusProxy.new(connection, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null,
      'net.hadess.SensorProxy', '/net/hadess/SensorProxy', 'net.hadess.SensorProxy',
      cancellable, (_proxy, result) => this._try(cancellable, () => {
        const proxy = Gio.DBusProxy.new_finish(result);
        if (cancellable.is_cancelled()) return;
        this._proxy = proxy;
        proxy.connect('g-properties-changed', this.properties_changed.bind(this));
        proxy.connect('notify::g-name-owner', () => this._claim(proxy));
        this._claim(proxy);
      }));
  }

  _claim(proxy) {
    const owner = proxy.g_name_owner;
    if (proxy !== this._proxy || !owner) return;
    const cancellable = this._cancellable;
    proxy.call('ClaimAccelerometer', null, Gio.DBusCallFlags.NONE, -1, cancellable, (_p, res) => this._try(cancellable, () => {
      proxy.call_finish(res);
      if (cancellable.is_cancelled() || proxy.g_name_owner !== owner) return;
      proxy.call('org.freedesktop.DBus.Properties.Get', new GLib.Variant('(ss)', ['net.hadess.SensorProxy', 'AccelerometerOrientation']),
        Gio.DBusCallFlags.NONE, -1, cancellable, (_q, reply) => this._try(cancellable, () => {
          const [value] = proxy.call_finish(reply).deep_unpack();
          if (cancellable.is_cancelled() || proxy.g_name_owner !== owner) return;
          proxy.set_cached_property('AccelerometerOrientation', value);
          this._claimed_owner = owner;
        }));
    }));
  }

  _try(cancellable, func) {
    try {
      func();
    } catch (e) {
      if (!cancellable.is_cancelled()) console.error(e);
    }
  }

  get_accelerometer_orientation() {
    if (this._claimed_owner && this._claimed_owner === this._proxy?.g_name_owner) {
      let variant = this._proxy.get_cached_property('AccelerometerOrientation');
      // GJS owns this reference and drops it on its own. An explicit unref()
      // here released the proxy's cached value a second time.
      return variant?.unpack();
    }

    return undefined;
  }

  properties_changed(proxy, changed, _invalidated) {
    if (proxy !== this._proxy) return;
    let properties = changed.deep_unpack();
    for (let [name, value] of Object.entries(properties)) {
      if (name !== 'AccelerometerOrientation') continue;
      let target = value.unpack();
      this._rotate_cb(target);
    }
  }
}

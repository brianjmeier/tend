# A NixOS system with the nixpkgs of the repo's flake, for tests only.
# Tend knows an app there by the store path its program is in, when the system itself is made of it.
{
  flake,
  probe,
  electron,
  system ? builtins.currentSystem,
}:

let
  inherit ((builtins.getFlake flake).inputs) nixpkgs;
  pkgs = import nixpkgs { inherit system; };
  inherit (pkgs) lib;

  python = pkgs.python3.withPackages (all: [
    all.pygobject3
    all.pycairo
    all.pyqt6
  ]);
  typelibs = lib.makeSearchPathOutput "out" "lib/girepository-1.0" [
    pkgs.at-spi2-core
    pkgs.gdk-pixbuf
    pkgs.glib
    pkgs.gobject-introspection-unwrapped
    pkgs.gtk3
    pkgs.harfbuzz
    pkgs.pango
  ];

  # GTK ends an app that opens a file dialog and finds none of these, so NixOS wraps every app with them.
  schemas = lib.concatMapStringsSep ":" (one: "${one}/share/gsettings-schemas/${one.name}") [
    pkgs.gtk3
    pkgs.gsettings-desktop-schemas
  ];

  entry =
    name:
    pkgs.makeDesktopItem {
      name = "probe-${name}";
      desktopName = "Probe ${name}";
      exec = "probe-${name} %U";
      startupWMClass = "probe-${name}";
    };

  scripted =
    name: script:
    pkgs.stdenv.mkDerivation {
      pname = "probe-${name}";
      version = "1";
      src = probe;
      nativeBuildInputs = [
        pkgs.copyDesktopItems
        pkgs.makeWrapper
        python
      ];
      buildInputs = [ pkgs.python3 ];
      desktopItems = [ (entry name) ];
      buildPhase = ''
        gcc -O1 -DSCRIPT="\"$out/share/probe.py\"" -o probe-${name} run.c $(python3-config --includes --ldflags --embed)
      '';
      installPhase = ''
        runHook preInstall
        install -Dm644 ${script}.py $out/share/probe.py
        install -Dm755 probe-${name} $out/bin/probe-${name}
        wrapProgram $out/bin/probe-${name} \
          --set PYTHONPATH ${python}/${python.sitePackages} \
          --set GI_TYPELIB_PATH ${typelibs} \
          --prefix XDG_DATA_DIRS : ${schemas} \
          --set QT_PLUGIN_PATH ${pkgs.qt6.qtbase}/${pkgs.qt6.qtbase.qtPluginPrefix}
        runHook postInstall
      '';
    };

  chromium = pkgs.stdenv.mkDerivation {
    pname = "probe-electron";
    version = "1";
    src = electron;
    nativeBuildInputs = [
      pkgs.autoPatchelfHook
      pkgs.copyDesktopItems
      pkgs.makeWrapper
    ];
    buildInputs = [
      pkgs.alsa-lib
      pkgs.at-spi2-core
      pkgs.cairo
      pkgs.cups
      pkgs.dbus
      pkgs.expat
      pkgs.glib
      pkgs.gtk3
      pkgs.libdrm
      pkgs.libgbm
      pkgs.libx11
      pkgs.libxcb
      pkgs.libxcomposite
      pkgs.libxdamage
      pkgs.libxext
      pkgs.libxfixes
      pkgs.libxkbcommon
      pkgs.libxrandr
      pkgs.nspr
      pkgs.nss
      pkgs.pango
      pkgs.stdenv.cc.cc.lib
      pkgs.systemdLibs
    ];
    desktopItems = [ (entry "electron") ];
    dontStrip = true;
    installPhase = ''
      runHook preInstall
      mkdir -p $out/lib $out/bin
      cp -r . $out/lib/probe-electron
      makeWrapper $out/lib/probe-electron/probe-electron $out/bin/probe-electron --prefix XDG_DATA_DIRS : ${schemas}
      runHook postInstall
    '';
  };

  # The Linux release, fitted to the store as nix/package.nix fits it.
  fit = pkgs.writeShellScriptBin "fit-tend" ''
    set -eu
    work=$(mktemp -d)
    cp -rL /opt/tend $work/tend
    chmod -R u+w $work/tend
    for one in $work/tend/bin/*; do
      ${pkgs.patchelf}/bin/patchelf --set-interpreter ${pkgs.stdenv.cc.bintools.dynamicLinker} "$one"
    done
    # Bun needs nothing but glibc, and breaks when it is told where that is.
    for one in cua-driver tend-computer; do
      ${pkgs.patchelf}/bin/patchelf --set-rpath ${
        lib.makeLibraryPath [
          pkgs.at-spi2-core
          pkgs.cairo
          pkgs.glib
          pkgs.gtk3
          pkgs.libx11
          pkgs.libxi
          pkgs.libxkbcommon
          pkgs.stdenv.cc.cc.lib
        ]
      } $work/tend/bin/$one
    done
    chmod -R a-w,a+rX $work/tend
    store=$(nix-store --add $work/tend)
    rm -rf /opt/tend
    ln -s "$store" /opt/tend
  '';
in
(nixpkgs.lib.nixosSystem {
  inherit system;
  modules = [
    {
      boot.isContainer = true;
      documentation.enable = false;
      system.stateVersion = "26.11";
      system.systemBuilderCommands = ''
        ln -s ${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; }} $out/fonts.conf
      '';
      environment.pathsToLink = [
        "/libexec"
        "/share"
      ];
      environment.systemPackages = [
        fit
        (scripted "gtk" "gtk")
        (scripted "qt" "qt")
        (scripted "secret" "gtk")
        chromium
        (pkgs.writeShellScriptBin "python3" ''
          export GI_TYPELIB_PATH=${typelibs}
          exec ${python}/bin/python3 "$@"
        '')
        pkgs.adwaita-icon-theme
        pkgs.at-spi2-core
        pkgs.dbus
        pkgs.gsettings-desktop-schemas
        pkgs.imagemagick
        pkgs.jq
        # Xfce's own shortcuts, and what reads them.
        pkgs.libxfce4ui
        pkgs.xfconf
        pkgs.procps
        pkgs.sway-unwrapped
        pkgs.tigervnc
        pkgs.wmctrl
        pkgs.xdg-desktop-portal-gtk
        pkgs.xdotool
        pkgs.xfwm4
        pkgs.xinput
        pkgs.xprop
        pkgs.xset
        pkgs.xterm
        pkgs.xwininfo
      ];
    }
  ];
}).config.system.build.toplevel

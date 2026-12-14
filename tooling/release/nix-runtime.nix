{ system ? builtins.currentSystem }:
let
  flake = builtins.getFlake (toString ../..);
  pkgs = flake.inputs.nixpkgs.legacyPackages.${system};
  inherit (pkgs) lib;
  interpreter = if system == "x86_64-linux" then "lib64/ld-linux-x86-64.so.2" else "lib/ld-linux-aarch64.so.1";
  libraries = with pkgs; [
    stdenv.cc.cc glibc openssl gtk3 webkitgtk_4_1 libsoup_3 glib
    libayatana-appindicator librsvg cairo gdk-pixbuf pango harfbuzz
    libnotify fontconfig zlib dbus
  ];
  # The updater checks personal code with a clean environment. Mirror the
  # fallback path NixOS provides when the child has no NIX_LD variables.
  loader = pkgs.buildEnv {
    name = "tend-ld-library-path";
    paths = map lib.getLib libraries;
    pathsToLink = [ "/lib" ];
    extraPrefix = "/share/nix-ld";
    ignoreCollisions = true;
    postBuild = "ln -s ${pkgs.stdenv.cc.bintools.dynamicLinker} $out/share/nix-ld/lib/ld.so";
  };
  runtime = with pkgs; [
    bash coreutils gnused gnugrep gawk findutils procps util-linux
    gnutar gzip openssh gitMinimal python3 dbus xvfb-run xauth
  ];
in pkgs.runCommand "tend-nix-runtime" {} ''
  mkdir -p "$out"/{etc/ssl/certs,lib,lib64,bin,usr/bin,tmp,run/current-system}
  ln -s ${loader} "$out/run/current-system/sw"
  ln -s ${pkgs.nix-ld}/libexec/nix-ld "$out/${interpreter}"
  ln -s ${pkgs.bash}/bin/bash "$out/bin/sh"
  ln -s ${pkgs.makeDBusConf} "$out/etc/dbus-1"
  grep -q '<listen>' "$out/etc/dbus-1/session.conf"
  ln -s ${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt "$out/etc/ssl/certs/ca-certificates.crt"
  ln -s ${pkgs.coreutils}/bin/env "$out/usr/bin/env"
  echo 112233445566778899aabbccddeeff00 > "$out/etc/machine-id"
  cat >"$out/bin/run" <<'SH'
  #!${pkgs.bash}/bin/bash
  set -eu
  export PATH=${lib.makeBinPath runtime}:/bin
  export NIX_LD=/run/current-system/sw/share/nix-ld/lib/ld.so
  export NIX_LD_LIBRARY_PATH=/run/current-system/sw/share/nix-ld/lib
  export GIO_MODULE_DIR=${pkgs.glib-networking}/lib/gio/modules
  export FONTCONFIG_FILE=${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; }}
  export XDG_DATA_DIRS=${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}:${pkgs.gtk3}/share
  export SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
  python3 -c 'import ssl, sys; sys.exit(0 if ssl.create_default_context().get_ca_certs() else "No trusted roots in the Nix fixture")'
  dbus-run-session -- true
  env -i BUN_BE_BUN=1 /fixture/new/Tend/bin/tend-daemon --version
  exec "$@"
  SH
  chmod +x "$out/bin/run"
''

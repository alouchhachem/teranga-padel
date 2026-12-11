import { type Scene, type SceneNode, type ShareFont } from '@tournois/core';
import type { ComponentRef, Ref } from 'react';
import { Image, Text, View, type TextStyle } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { fontFamily } from '@/theme';

const LOGO_WHITE = require('../../../assets/images/logo-mark-white.png');
const LOGO_GREEN = require('../../../assets/images/logo-mark-green.png');

/** Couleur claire (luminance > 0,5) : le logo blanc s'y voit, sinon le vert. */
function isLight(hex: string) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.5;
}

/*
 * Rendu React Native d'une scène de visuel (`shareScene`, @tournois/core) : mêmes positions et tailles que
 * le rendu Canvas du site, multipliées par `scale` (aperçu réduit, ou 1 px d'image = 1 px physique pour
 * la capture par react-native-view-shot).
 */

const FONT: Record<ShareFont, string> = { display: fontFamily.display, body: fontFamily.body, bodySemi: fontFamily.bodySemiBold };

function textStyle(font: ShareFont, size: number, lineHeight: number, s: number): TextStyle {
  return {
    fontFamily: FONT[font],
    fontSize: size * s,
    lineHeight: lineHeight * s,
    includeFontPadding: false,
    textAlignVertical: 'center',
  };
}

function Node({ node, index, scene, s, photoUri }: { node: SceneNode; index: number; scene: Scene; s: number; photoUri: string | null }) {
  switch (node.type) {
    case 'linear': {
      const id = `l${index}`;
      return (
        <Svg style={{ position: 'absolute', left: node.x * s, top: node.y * s }} width={node.w * s} height={node.h * s}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              {node.stops.map((stop, i) => (
                <Stop key={i} offset={stop.at} stopColor={stop.color} stopOpacity={stop.opacity} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={node.w * s} height={node.h * s} fill={`url(#${id})`} />
        </Svg>
      );
    }
    case 'radial': {
      const id = `r${index}`;
      return (
        <Svg style={{ position: 'absolute', left: 0, top: 0 }} width={scene.width * s} height={scene.height * s}>
          <Defs>
            <RadialGradient id={id} cx={node.cx * s} cy={node.cy * s} r={node.r * s} fx={node.cx * s} fy={node.cy * s} gradientUnits="userSpaceOnUse">
              <Stop offset={0} stopColor={node.color} stopOpacity={1} />
              <Stop offset={1} stopColor={node.color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={scene.width * s} height={scene.height * s} fill={`url(#${id})`} />
        </Svg>
      );
    }
    case 'rect':
      return (
        <View
          style={{
            position: 'absolute',
            left: node.x * s,
            top: node.y * s,
            width: node.w * s,
            height: node.h * s,
            borderRadius: node.r * s,
            backgroundColor: node.fill,
            borderColor: node.stroke,
            borderWidth: node.stroke && node.strokeWidth ? node.strokeWidth * s : 0,
            borderStyle: node.dashed ? 'dashed' : 'solid',
          }}
        />
      );
    case 'circle':
      return (
        <View
          style={{
            position: 'absolute',
            left: (node.cx - node.r) * s,
            top: (node.cy - node.r) * s,
            width: node.r * 2 * s,
            height: node.r * 2 * s,
            borderRadius: node.r * s,
            backgroundColor: node.fill,
            borderColor: node.stroke,
            borderWidth: node.stroke && node.strokeWidth ? node.strokeWidth * s : 0,
          }}
        />
      );
    case 'text': {
      // Marge de sécurité : un écart de rendu de quelques pixels ne doit pas couper le texte.
      const slack = 6;
      const left = node.align === 'right' ? node.x - slack : node.align === 'center' ? node.x - slack / 2 : node.x;
      return (
        <View style={{ position: 'absolute', left: left * s, top: node.y * s, width: (node.w + slack) * s }}>
          {node.lines.map((line, i) => (
            <Text
              key={i}
              allowFontScaling={false}
              numberOfLines={1}
              style={[textStyle(node.font, node.size, node.lineHeight, s), { color: node.color, textAlign: node.align, letterSpacing: node.letterSpacing * s, height: node.lineHeight * s }]}>
              {line}
            </Text>
          ))}
        </View>
      );
    }
    case 'runs':
      return (
        <View style={{ position: 'absolute', left: node.x * s, top: node.y * s, width: node.w * s }}>
          <Text allowFontScaling={false} numberOfLines={1} style={[textStyle('body', node.size, node.lineHeight, s), { textAlign: node.align, height: node.lineHeight * s }]}>
            {node.runs.map((r, i) => (
              <Text key={i} style={{ fontFamily: FONT[r.font], color: r.color }}>
                {r.text}
              </Text>
            ))}
          </Text>
        </View>
      );
    case 'logo':
      // Nouveau logo (image) : blanc si le texte du visuel est clair, vert sinon ; centré dans le carré prévu.
      return (
        <Image
          source={isLight(node.ink) ? LOGO_WHITE : LOGO_GREEN}
          resizeMode="contain"
          style={{ position: 'absolute', left: node.x * s, top: node.y * s, width: node.size * s, height: node.size * s }}
        />
      );
    case 'image':
      // Logo du tournoi ou d'un sponsor (image publique), contenu dans le rectangle.
      return <Image source={{ uri: node.src }} resizeMode="contain" style={{ position: 'absolute', left: node.x * s, top: node.y * s, width: node.w * s, height: node.h * s }} />;
    case 'photo':
      return photoUri ? (
        <Image source={{ uri: photoUri }} resizeMode="cover" style={{ position: 'absolute', left: node.x * s, top: node.y * s, width: node.w * s, height: node.h * s }} />
      ) : null;
  }
}

/** Visuel à l'échelle `scale` (taille affichée = taille de l'image × scale). */
export function ShareVisual({ scene, scale, photoUri, ref }: { scene: Scene; scale: number; photoUri: string | null; ref?: Ref<ComponentRef<typeof View>> }) {
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ width: scene.width * scale, height: scene.height * scale, overflow: 'hidden', backgroundColor: scene.background }}>
      {scene.nodes.map((node, i) => (
        <Node key={i} node={node} index={i} scene={scene} s={scale} photoUri={photoUri} />
      ))}
    </View>
  );
}

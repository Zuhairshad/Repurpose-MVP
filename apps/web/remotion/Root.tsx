import React from "react";
import { Composition } from "remotion";
import { ArcpostRoute, composition } from "./ArcpostRoute";

export const RemotionRoot: React.FC = () => <Composition {...composition} />;

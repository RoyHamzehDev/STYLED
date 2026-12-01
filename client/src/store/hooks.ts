import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from ".";

// Typed versions of useDispatch / useSelector: components get autocomplete for the state
// and the dispatch type knows about thunks. Use these instead of the plain react-redux hooks.
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

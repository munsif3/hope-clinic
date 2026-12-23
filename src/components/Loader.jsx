import React from 'react';
const Loader = ({ text = "Loading...", fullScreen = false }) => {
    const content = (
        <div role="status" className="flex flex-col items-center justify-center gap-3 p-8">
            <div className="loading-mark" aria-hidden="true"></div>
            <p className="text-slate-500 text-sm font-medium">{text}</p>
        </div>
    );

    if (fullScreen) {
        return (
            <div className="fixed inset-0 bg-white/80 backdrop-blur-sm z-50 flex items-center justify-center">
                {content}
            </div>
        );
    }

    return (
        <div className="flex items-center justify-center min-h-[200px]">
            {content}
        </div>
    );
};

export default Loader;
